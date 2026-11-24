import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/**
 * Driver-neutral database handle (Neon in prod, PGlite in tests and local
 * dev). Built without a relational schema on purpose: there is no
 * `db.query.claims` path, so claims are only reachable through the table
 * import that ESLint restricts (see src/db/claims.ts).
 */
export type Db = PgDatabase<PgQueryResultHKT>;

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");
