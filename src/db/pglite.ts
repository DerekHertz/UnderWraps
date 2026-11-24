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
