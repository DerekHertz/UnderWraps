import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";

// Load .env* files the way `next dev` does (shell values win over files), so
// the CLI targets the same database as the app. Without this, DATABASE_URL or
// PGLITE_DATA_DIR set only in .env.local is ignored and the CLI silently falls
// back to ./.pglite.
loadEnvConfig(process.cwd(), true);

// `pnpm db:migrate` targets Neon when DATABASE_URL is set, otherwise a local
// on-disk PGlite database (PGLITE_DATA_DIR, default ./.pglite).
const url = process.env.DATABASE_URL;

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
