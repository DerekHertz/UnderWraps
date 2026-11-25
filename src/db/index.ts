import type { Db } from "./client";

export type { Db } from "./client";

export type DbDriver = "neon" | "pglite";

type DbEnv = Readonly<Record<string, string | undefined>>;

/**
 * DATABASE_URL set means Neon; otherwise PGlite (tests, local dev, e2e).
 * A Vercel production deploy without DATABASE_URL is a misconfiguration, so
 * it fails loudly instead of serving from a throwaway in-memory database.
 */
export function selectDriver(env: DbEnv): DbDriver {
  if (env.DATABASE_URL) return "neon";
  if (env.VERCEL_ENV === "production") {
    throw new Error("DATABASE_URL must be set in production");
  }
  return "pglite";
}

let dbPromise: Promise<Db> | undefined;

/** The app's database, created on first use (never at import or build time). */
export function getDb(): Promise<Db> {
  dbPromise ??= openDb(process.env).catch((error: unknown) => {
    dbPromise = undefined;
    throw error;
  });
  return dbPromise;
}

async function openDb(env: NodeJS.ProcessEnv): Promise<Db> {
  if (selectDriver(env) === "neon") {
    // node-postgres on Vercel Fluid compute, as Neon recommends: one pool per function instance,
    // shared by the requests it serves. DATABASE_URL is Neon's pooled (PgBouncer) URL, so many
    // instances don't exhaust Postgres. Interactive transactions (kid + manager link, row locks)
    // check out one client for their whole span.
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { attachDatabasePool } = await import("@vercel/functions");
    const pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 10,
      // attachDatabasePool keeps the instance alive this long after a client is released, so
      // idle connections close cleanly before Vercel suspends it instead of leaking.
      idleTimeoutMillis: 5_000,
      // A suspended Neon compute takes a few hundred ms to wake; fail a request rather than hang.
      connectionTimeoutMillis: 10_000,
    });
    attachDatabasePool(pool);
    return drizzle({ client: pool });
  }
  // Local only: migrations are applied on open. PGLITE_DATA_DIR persists data
  // between restarts; unset means in-memory. Shared per process: see openSharedPglite.
  const { openSharedPglite } = await import("./pglite");
  return openSharedPglite(env.PGLITE_DATA_DIR);
}
