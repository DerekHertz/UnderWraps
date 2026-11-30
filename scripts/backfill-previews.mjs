// `pnpm backfill:previews [--production] [--apply]` (#98): fills empty price, picture and stand-in
// titles on wishes saved with a link. A dry run unless --apply. See docs/deploy.md, "Backfill link
// details".
//
// Loads the environment with Next's own loader, as scripts/seed.mjs does. --production loads it as
// a production server would, so `.env.production.local` wins over `.env.local`. Then it runs
// src/links/backfill-cli.ts under tsx with the react-server condition, so the link preview's
// `server-only` guard resolves as it does on the server.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");

const root = path.resolve(import.meta.dirname, "..");
const production = process.argv.includes("--production");
const { loadedEnvFiles } = loadEnvConfig(root, !production, { info: () => {}, error: () => {} });
console.log(
  `Environment files: ${loadedEnvFiles.map((file) => path.basename(file.path)).join(", ") || "none"}`,
);

// Same default as `pnpm db:seed`: without a DATABASE_URL, the on-disk PGlite database `pnpm dev`
// reads, not a throwaway in-memory one.
if (!production && !process.env.DATABASE_URL && !process.env.PGLITE_DATA_DIR) {
  process.env.PGLITE_DATA_DIR = "./.pglite";
}

const child = spawn(
  process.execPath,
  [
    "--conditions=react-server",
    "--import",
    "tsx",
    path.join(root, "src", "links", "backfill-cli.ts"),
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit", env: { ...process.env, BACKFILL_PREVIEWS_CLI: "1" } },
);
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
