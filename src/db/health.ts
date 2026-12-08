import { sql } from "drizzle-orm";
import journal from "../../drizzle/meta/_journal.json";
import type { Db } from "./client";

/**
 * The newest migration this build was made with, inlined from the journal at build time. drizzle
 * records an applied migration as a row in drizzle.__drizzle_migrations whose created_at is that
 * journal entry's `when` (drizzle-orm's pg migrator, which `pnpm db:migrate` and
 * scripts/vercel-build.mjs both run). It keeps no tag, so `when` is what identifies it.
 */
export const EXPECTED_MIGRATION: number = journal.entries.at(-1)!.when;

/**
 * How many migrations this build was made with. drizzle-orm 0.45's migrator applies a journal entry
 * only when its `when` is newer than the newest row, so of two entries with the same `when` the
 * second is never applied while the newest `when` still matches: the row count tells them apart.
 * Each row also holds a sha256 of its .sql file, but that depends on the file's line endings at
 * migrate time, so it isn't compared.
 */
export const EXPECTED_MIGRATION_COUNT: number = journal.entries.length;

/** How long one instance of the health route reuses a finished check. */
export const HEALTH_REUSE_MS = 5_000;

/**
 * The longest a health answer waits on the database before it is "down". The query also carries it
 * as its statement_timeout, so Postgres cancels it instead of leaving it running.
 */
export const HEALTH_DEADLINE_MS = 3_000;

/**
 * How long a check that has not settled keeps the next one from starting. The pool gives up a
 * connection attempt after 10 s and Postgres cancels the query at HEALTH_DEADLINE_MS, so a check
 * settles well before this unless the driver hangs; then one more query may start.
 */
export const HEALTH_ABANDON_MS = 30_000;

/** "behind": migrations this build expects are missing. "ahead": a newer build migrated it. */
export type SchemaState = "match" | "behind" | "ahead" | "missing" | "unknown";

export type Health = { ok: boolean; db: "up" | "down"; schema: SchemaState };

/** Postgres error codes for a missing table and a missing schema: the database answered. */
const NO_MIGRATIONS_TABLE = new Set(["42P01", "3F000"]);

const DOWN: Health = { ok: false, db: "down", schema: "unknown" };

/**
 * One query: the newest migration applied to `db` and how many there are, compared with what this
 * build expects. A database that can't answer is "down". The result holds only these fixed words:
 * never a driver message, which can name the host or user, and never the migration itself.
 */
export async function checkHealth(
  getDb: () => Promise<Db>,
  expected: number = EXPECTED_MIGRATION,
  expectedCount: number = EXPECTED_MIGRATION_COUNT,
): Promise<Health> {
  let latest: number | null;
  let applied: number;
  try {
    const db = await getDb();
    const result = (await db.transaction(async (tx) => {
      // Postgres cancels the query itself past the deadline; SET LOCAL ends with the transaction.
      await tx.execute(sql.raw(`set local statement_timeout = ${HEALTH_DEADLINE_MS}`));
      return tx.execute(
        sql`select max(created_at) as latest, count(*) as applied from drizzle.__drizzle_migrations`,
      );
    })) as unknown as {
      rows: { latest: string | number | bigint | null; applied: string | number | bigint }[];
    };
    const value = result.rows[0]?.latest;
    latest = value == null ? null : Number(value);
    applied = Number(result.rows[0]?.applied ?? 0);
  } catch (error) {
    const code = errorCode(error);
    console.error(`[health] database check failed (code ${code ?? "unknown"})`);
    if (code && NO_MIGRATIONS_TABLE.has(code)) return { ok: false, db: "up", schema: "missing" };
    return DOWN;
  }
  const schema: SchemaState =
    latest === null
      ? "missing"
      : latest < expected || (latest === expected && applied < expectedCount)
        ? "behind"
        : latest > expected || applied > expectedCount
          ? "ahead"
          : "match";
  return { ok: schema === "match", db: "up", schema };
}

/**
 * The health answer for one instance's requests. Requests share one check, in flight or finished
 * within HEALTH_REUSE_MS, and none waits longer than HEALTH_DEADLINE_MS: past it the answer is
 * "down". Until a timed-out query settles (or HEALTH_ABANDON_MS passes) no new one starts, and
 * requests get "down" at once, so a slow database sees at most one health query per instance.
 */
export function sharedHealthCheck(getDb: () => Promise<Db>): () => Promise<Health> {
  let last: { at: number; health: Promise<Health> } | undefined;
  let running: { since: number } | undefined;
  return () => {
    const now = Date.now();
    if (last && now - last.at < HEALTH_REUSE_MS) return last.health;
    if (running && now - running.since < HEALTH_ABANDON_MS) {
      console.error("[health] the previous database check has not finished; answering down");
      last = { at: now, health: Promise.resolve(DOWN) };
      return last.health;
    }
    const token = { since: now };
    running = token;
    const query = checkHealth(getDb).finally(() => {
      if (running === token) running = undefined;
    });
    last = { at: now, health: withDeadline(query) };
    return last.health;
  };
}

/** `check`, or "down" if it hasn't settled within HEALTH_DEADLINE_MS. */
function withDeadline(check: Promise<Health>): Promise<Health> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<Health>((resolve) => {
    timer = setTimeout(() => {
      console.error("[health] database check passed its deadline; answering down");
      resolve(DOWN);
    }, HEALTH_DEADLINE_MS);
  });
  return Promise.race([check, deadline]).finally(() => clearTimeout(timer));
}

/** The Postgres error code, from the error or the driver error drizzle wraps in `cause`. */
function errorCode(error: unknown): string | undefined {
  for (let e = error, depth = 0; e && typeof e === "object" && depth < 5; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}
