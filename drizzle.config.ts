import { defineConfig } from "drizzle-kit";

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
