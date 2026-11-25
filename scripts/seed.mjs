// `pnpm db:seed`: loads the environment `next dev` would (Next's own loader, so `.env.local` wins,
// as in scripts/drizzle-kit.mjs), then runs src/seed/cli.ts under tsx so it can use the app's
// `@/` imports. Refuses outright when NODE_ENV=production unless SEED_DEMO=1.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");

const root = path.resolve(import.meta.dirname, "..");
loadEnvConfig(root, process.env.NODE_ENV !== "production");

// Same default as `pnpm db:migrate`: without a DATABASE_URL, seed the on-disk PGlite database, not
// a throwaway in-memory one. `pnpm dev` reads it when PGLITE_DATA_DIR=./.pglite is set.
if (!process.env.DATABASE_URL && !process.env.PGLITE_DATA_DIR) {
  process.env.PGLITE_DATA_DIR = "./.pglite";
}

const child = spawn(
  process.execPath,
  ["--import", "tsx", path.join(root, "src", "seed", "cli.ts")],
  { cwd: root, stdio: "inherit", env: process.env },
);
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
