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
 * The longest a health answer waits on the database before it is "down". Past it the check's
 * connection is destroyed, not returned to the pool, so nothing it started is left running here.
 */
export const HEALTH_DEADLINE_MS = 3_000;

/** "behind": migrations this build expects are missing. "ahead": a newer build migrated it. */
export type SchemaState = "match" | "behind" | "ahead" | "missing" | "unknown";

export type Health = { ok: boolean; db: "up" | "down"; schema: SchemaState };

/** Postgres error codes for a missing table and a missing schema: the database answered. */
const NO_MIGRATIONS_TABLE = new Set(["42P01", "3F000"]);

const DOWN: Health = { ok: false, db: "down", schema: "unknown" };

const MIGRATIONS_QUERY =
  "select max(created_at) as latest, count(*) as applied from drizzle.__drizzle_migrations";

type MigrationsRow = { latest: string | number | bigint | null; applied: string | number | bigint };

/** One connection checked out for the check: pg's PoolClient has this shape. */
type HealthClient = {
  query(text: string): Promise<{ rows: unknown[] }>;
  /** `true` destroys the connection instead of returning it to the pool. */
  release(destroy?: boolean): void;
};

/**
 * Where the check gets its connection. On Neon, `db.$client` is the app's pg Pool, whose
 * `connect()` checks one out. PGlite (local dev, tests) is one in-process connection with nothing
 * to check out or destroy.
 */
function connectFor(db: Db): () => Promise<HealthClient> {
  const client = (db as unknown as { $client: unknown }).$client as {
    connect?: () => Promise<HealthClient>;
    query: (text: string) => Promise<{ rows: unknown[] }>;
  };
  if (typeof client.connect === "function") return () => client.connect!();
  return async () => ({ query: (text) => client.query(text), release: () => {} });
}

class DeadlinePassed extends Error {}

/**
 * The migrations row, read on one connection the check checks out itself. Every step races the
 * deadline. On success the connection goes back to the pool; on an error or the deadline it is
 * destroyed, which frees its pool slot. A connection that arrives after the deadline is destroyed
 * as soon as it does; a connect that fails leaves nothing checked out.
 */
async function readMigrations(getDb: () => Promise<Db>): Promise<MigrationsRow | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new DeadlinePassed()), HEALTH_DEADLINE_MS);
  });
  const race = <T>(step: Promise<T>) => Promise.race([step, deadline]);
  try {
    const connecting = connectFor(await race(getDb()))();
    let client: HealthClient;
    try {
      client = await race(connecting);
    } catch (error) {
      connecting.then((late) => late.release(true)).catch(() => {});
      throw error;
    }
    try {
      const { rows } = await race(client.query(MIGRATIONS_QUERY));
      client.release();
      return rows[0] as MigrationsRow | undefined;
    } catch (error) {
      client.release(true);
      throw error;
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The newest migration applied to the database and how many there are, compared with what this
 * build expects. A database that can't answer within HEALTH_DEADLINE_MS is "down". The result holds
 * only these fixed words: never a driver message, which can name the host or user, and never the
 * migration itself.
 */
export async function checkHealth(
  getDb: () => Promise<Db>,
  expected: number = EXPECTED_MIGRATION,
  expectedCount: number = EXPECTED_MIGRATION_COUNT,
): Promise<Health> {
  let latest: number | null;
  let applied: number;
  try {
    const row = await readMigrations(getDb);
    latest = row?.latest == null ? null : Number(row.latest);
    applied = Number(row?.applied ?? 0);
  } catch (error) {
    if (error instanceof DeadlinePassed) {
      console.error("[health] database check passed its deadline; answering down");
      return DOWN;
    }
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
 * within HEALTH_REUSE_MS. A check settles within HEALTH_DEADLINE_MS (shorter than the reuse window),
 * so concurrent requests always share it, and a slow database sees at most one health query per
 * instance per window.
 */
export function sharedHealthCheck(getDb: () => Promise<Db>): () => Promise<Health> {
  let last: { at: number; health: Promise<Health> } | undefined;
  return () => {
    const now = Date.now();
    if (last && now - last.at < HEALTH_REUSE_MS) return last.health;
    last = { at: now, health: checkHealth(getDb) };
    return last.health;
  };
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
