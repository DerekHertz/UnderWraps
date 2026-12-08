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

/** How long one instance of the health route reuses a finished check. */
export const HEALTH_REUSE_MS = 5_000;

/** "behind": migrations this build expects are missing. "ahead": a newer build migrated it. */
export type SchemaState = "match" | "behind" | "ahead" | "missing" | "unknown";

export type Health = { ok: boolean; db: "up" | "down"; schema: SchemaState };

/** Postgres error codes for a missing table and a missing schema: the database answered. */
const NO_MIGRATIONS_TABLE = new Set(["42P01", "3F000"]);

/**
 * One query: the newest migration applied to `db`, compared with `expected`. A database that can't
 * answer is "down". The result holds only these fixed words: never a driver message, which can
 * name the host or user, and never the migration itself.
 */
export async function checkHealth(
  getDb: () => Promise<Db>,
  expected: number = EXPECTED_MIGRATION,
): Promise<Health> {
  let latest: number | null;
  try {
    const db = await getDb();
    const result = (await db.execute(
      sql`select max(created_at) as latest from drizzle.__drizzle_migrations`,
    )) as unknown as { rows: { latest: string | number | bigint | null }[] };
    const value = result.rows[0]?.latest;
    latest = value == null ? null : Number(value);
  } catch (error) {
    const code = errorCode(error);
    console.error(`[health] database check failed (code ${code ?? "unknown"})`);
    if (code && NO_MIGRATIONS_TABLE.has(code)) return { ok: false, db: "up", schema: "missing" };
    return { ok: false, db: "down", schema: "unknown" };
  }
  const schema: SchemaState =
    latest === null
      ? "missing"
      : latest === expected
        ? "match"
        : latest < expected
          ? "behind"
          : "ahead";
  return { ok: schema === "match", db: "up", schema };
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
