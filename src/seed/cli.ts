import { getDb } from "@/db";
import { assertSeedAllowed, runSeed } from "./seed";

// Entry for `pnpm db:seed` (scripts/seed.mjs loads the environment and runs this under tsx).
// getDb() picks Neon when DATABASE_URL is set, else PGlite at PGLITE_DATA_DIR with migrations
// applied on open, exactly as the app does.

type Closable = { close?: () => Promise<void>; end?: () => Promise<void> };

async function main() {
  // Checked before any connection opens: a refused seed never touches a database.
  assertSeedAllowed(process.env);
  const where = process.env.DATABASE_URL
    ? "the database at DATABASE_URL"
    : `local PGlite at ${process.env.PGLITE_DATA_DIR ?? "(in memory)"}`;

  const db = await getDb();
  try {
    const summary = await runSeed(process.env, db);
    console.log(
      summary.familyCreated
        ? `Seeded the ${summary.adults + summary.kids}-member Marigold family into ${where}: ` +
            `${summary.adults} adults, ${summary.kids} kids, ${summary.wishes} wishes, ` +
            `${summary.claims} claims.`
        : `The Marigold family is already in ${where}; added only what was missing.`,
    );
  } finally {
    const client = (db as unknown as { $client?: Closable }).$client;
    await (client?.close?.() ?? client?.end?.());
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
