// Usage: pnpm smoke:local
// Runs `pnpm smoke:prod` against a local production build: `next build`, then `next start` on a
// free port with a throwaway PGlite database, then the smoke checks, then stops the server.
// Variables a production deploy never has are blanked, whatever the .env files say.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { smoke } from "./smoke-prod.mjs";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer().once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await fetch(url, { redirect: "manual" });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`server at ${url} did not answer within ${timeoutMs / 1000}s`);
}

function stop(child) {
  if (child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

const dbDir = mkdtempSync(path.join(tmpdir(), "gift-app-smoke-"));
const env = {
  ...process.env,
  // Empty, not unset: Next.js never fills a variable that is already set from .env files.
  DATABASE_URL: "",
  PGLITE_DATA_DIR: dbDir,
  AUTH_TEST_MODE: "",
  GIFT_DEV_UI: "",
  VERCEL_ENV: "",
  // Throwaway, so Auth.js can start; never used outside this run.
  AUTH_SECRET: "smoke-local-only-not-a-secret-0123456789abcdef",
  // `next start` on localhost: Vercel sets this up itself.
  AUTH_TRUST_HOST: "1",
};
delete env.NODE_ENV;

const build = spawnSync(process.execPath, [nextBin, "build"], { stdio: "inherit", env });
if (build.status !== 0) process.exit(build.status ?? 1);

const port = await freePort();
const baseUrl = `http://localhost:${port}`;
const server = spawn(process.execPath, [nextBin, "start", "--port", String(port)], {
  stdio: ["ignore", "inherit", "inherit"],
  env,
});
let ok = false;
try {
  await waitForServer(`${baseUrl}/sign-in`, 60_000);
  ok = await smoke(baseUrl);
} catch (error) {
  console.error(error.message);
} finally {
  stop(server);
  // Best effort: Windows can hold the PGlite files for a moment after the server exits.
  rmSync(dbDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(ok ? 0 : 1);
