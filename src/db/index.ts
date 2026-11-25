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
    // Pool (WebSocket) rather than HTTP: interactive transactions are needed,
    // e.g. creating a kid and its manager link together (kid_has_manager).
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    return drizzle({ client: new Pool({ connectionString: env.DATABASE_URL }) });
  }
  // Local only: migrations are applied on open. PGLITE_DATA_DIR persists data
  // between restarts; unset means in-memory. Shared per process: see openSharedPglite.
  const { openSharedPglite } = await import("./pglite");
  return openSharedPglite(env.PGLITE_DATA_DIR);
}
