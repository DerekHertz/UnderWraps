// Runs drizzle-kit with the environment `next dev` would load, so the CLI and
// the app agree on DATABASE_URL / PGLITE_DATA_DIR. Usage: node scripts/drizzle-kit.mjs <args>.
//
// drizzle-kit loads ./.env with dotenv before it reads drizzle.config.ts, so
// by then a .env value looks like a shell export and Next's loader can no
// longer let .env.local override it. Loading here, before drizzle-kit starts,
// leaves Next's loader as the only one: every key dotenv would read from .env
// is already set, and dotenv never overrides.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");

loadEnvConfig(process.cwd(), true);

const bin = path.join(path.dirname(require.resolve("drizzle-kit")), "bin.cjs");
const child = spawn(process.execPath, [bin, ...process.argv.slice(2)], {
  stdio: "inherit",
  // drizzle.config.ts refuses to run without this, so bare `drizzle-kit` can't
  // silently pick the .env database.
  env: { ...process.env, DRIZZLE_KIT_ENV: "next" },
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
