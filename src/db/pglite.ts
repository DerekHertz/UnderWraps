import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { MIGRATIONS_FOLDER } from "./client";

/** Opens PGlite (in-memory when `dataDir` is undefined) and applies all migrations. */
export async function openPglite(dataDir?: string) {
  const db = drizzle({ client: new PGlite(dataDir) });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

export type PgliteDb = Awaited<ReturnType<typeof openPglite>>;

/** A fresh, fully migrated in-memory database. Close it with `db.$client.close()`. */
export function createTestDb(): Promise<PgliteDb> {
  return openPglite();
}

const SHARED_KEY = Symbol.for("gift-app.pglite.shared");
type SharedRegistry = Map<string, Promise<PgliteDb>>;

function sharedRegistry(): SharedRegistry {
  const holder = globalThis as { [SHARED_KEY]?: SharedRegistry };
  return (holder[SHARED_KEY] ??= new Map());
}

/**
 * The process-wide PGlite for `dataDir` (one shared in-memory database when undefined), opened on
 * first use. Under `next dev` route handlers, pages and hot reloads each evaluate their own copy of
 * this module, so a module-level variable gives each its own database; the registry lives on
 * globalThis, which they all share. Two PGlite instances on one directory don't see each other's
 * writes and can corrupt it, so this is the only way the app opens one.
 */
export function openSharedPglite(dataDir?: string): Promise<PgliteDb> {
  const registry = sharedRegistry();
  const key = dataDir ? path.resolve(dataDir) : ":memory:";
  let db = registry.get(key);
  if (!db) {
    db = openPglite(dataDir).catch((error: unknown) => {
      registry.delete(key);
      throw error;
    });
    registry.set(key, db);
  }
  return db;
}
