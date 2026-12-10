import type { PoolConfig } from "pg";
import type { Db } from "./client";

export type { Db } from "./client";
export { clientOf, rowsOf } from "./client-of";
export type { DriverClient } from "./client-of";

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

/**
 * The app's database, created on first use (never at import or build time). Each call resolves the
 * current environment; the Neon and PGlite registries hold the per-database caches, so a changed
 * DATABASE_URL or PGLITE_DATA_DIR reaches its own database instead of a stale one.
 */
export function getDb(): Promise<Db> {
  return openDb(process.env);
}

async function openDb(env: NodeJS.ProcessEnv): Promise<Db> {
  if (selectDriver(env) === "neon") return sharedNeonDb(env.DATABASE_URL as string);
  // Local only: migrations are applied on open. PGLITE_DATA_DIR persists data
  // between restarts; unset means in-memory. Shared per process: see openSharedPglite.
  const { openSharedPglite } = await import("./pglite");
  return openSharedPglite(env.PGLITE_DATA_DIR);
}

export const POOL_IDLE_TIMEOUT_MS = 30_000;

const NEON_KEY = Symbol.for("gift-app.db.neon-pools");
type NeonRegistry = Map<string, Promise<Db>>;

function neonRegistry(): NeonRegistry {
  const holder = globalThis as { [NEON_KEY]?: NeonRegistry };
  return (holder[NEON_KEY] ??= new Map());
}

/**
 * The process-wide Neon database for `connectionString`, opened on first use: one pool per URL.
 * Next bundles route handlers, pages and the proxy with separate copies of this module, so a
 * module-level variable would give each copy its own pool, each with its own connection limit.
 * globalThis is shared by all of them, and keying by URL means a copy configured for another
 * database never receives this one's pool. A failed open is dropped, so the next request retries.
 */
function sharedNeonDb(connectionString: string): Promise<Db> {
  const registry = neonRegistry();
  const existing = registry.get(connectionString);
  if (existing) return existing;
  const entry: Promise<Db> = openNeonDb(connectionString).catch((error: unknown) => {
    if (registry.get(connectionString) === entry) registry.delete(connectionString);
    throw error;
  });
  registry.set(connectionString, entry);
  return entry;
}

/**
 * The pg pool settings for `connectionString`, as the app opens DATABASE_URL. The backfill CLI
 * (src/links/backfill-cli.ts) connects through these too, so the same string reaches the same
 * database, user and connection settings, parsed by the same driver.
 */
export function neonPoolConfig(connectionString: string) {
  return {
    connectionString,
    max: 10,
    // How long a released connection stays open for the next request. Someone reading a list for
    // a few seconds before the next tap should find it still open: a new connection costs a TCP
    // and TLS handshake plus Postgres startup, several round trips before the first query (#75).
    // attachDatabasePool keeps the instance alive this long after a client is released, so idle
    // connections still close cleanly before Vercel suspends it instead of leaking.
    idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
    // A suspended Neon compute takes a few hundred ms to wake; fail a request rather than hang.
    connectionTimeoutMillis: 10_000,
  } satisfies PoolConfig;
}

async function openNeonDb(connectionString: string): Promise<Db> {
  // node-postgres on Vercel Fluid compute, as Neon recommends: one pool per function instance,
  // shared by the requests it serves. DATABASE_URL is Neon's pooled (PgBouncer) URL, so many
  // instances don't exhaust Postgres. Interactive transactions (kid + manager link, row locks)
  // check out one client for their whole span.
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { attachDatabasePool } = await import("@vercel/functions");
  const pool = new Pool(neonPoolConfig(connectionString));
  // pg-pool emits `error` after evicting an idle client whose connection dropped (Neon suspends,
  // the pooler restarts). With no listener Node throws it and the whole instance goes down.
  pool.on("error", logIdleClientError);
  attachDatabasePool(pool);
  return drizzle({ client: pool });
}

/** Logs only the error code: pg's messages can name the host. */
function logIdleClientError(error: Error & { code?: string }): void {
  console.error(
    `[db] idle Postgres client dropped (code ${error.code ?? "unknown"}); pool continues`,
  );
}
