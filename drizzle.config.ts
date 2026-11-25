import { defineConfig } from "drizzle-kit";

// The environment comes from scripts/drizzle-kit.mjs (Next's loadEnvConfig, as
// `next dev` uses). Run bare, drizzle-kit loads .env before .env.local and can
// migrate a different database than the app uses, so refuse.
if (process.env.DRIZZLE_KIT_ENV !== "next") {
  throw new Error(
    "Run drizzle-kit through `pnpm db:generate` / `pnpm db:migrate` (node scripts/drizzle-kit.mjs <command>), which loads .env* like the app does.",
  );
}

// `pnpm db:migrate` targets Neon when DATABASE_URL is set, otherwise a local
// on-disk PGlite database (PGLITE_DATA_DIR, default ./.pglite). Neon recommends
// the direct connection for migrations, so DATABASE_URL_UNPOOLED (which
// `neon env pull` writes beside the pooled DATABASE_URL) wins when both are set.
// Alone it doesn't count: `DATABASE_URL= pnpm db:migrate` still means PGlite.
const url =
  process.env.DATABASE_URL && (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
  ...(url
    ? { dbCredentials: { url } }
    : {
        driver: "pglite",
        dbCredentials: { url: process.env.PGLITE_DATA_DIR ?? "./.pglite" },
      }),
});
