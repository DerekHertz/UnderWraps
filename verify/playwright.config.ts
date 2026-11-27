import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { HOST_RESOLVER_ARG } from "../e2e/fixture-shop";

// `pnpm verify` (scripts/verify.mjs) runs this config. It boots its own `next dev` with the
// test-only sign-in on VERIFY_PORT (default 3200; 3100/3101 belong to the e2e suite) against a
// disposable PGlite folder, drives verify/journey.spec.ts at both viewports, and stops the server.
export const PORT = Number(process.env.VERIFY_PORT ?? 3200);
const baseURL = `http://localhost:${PORT}`;

// Throwaway value so Auth.js can sign cookies. Not a real secret; never used outside verification.
const VERIFY_AUTH_SECRET = "verify-only-not-a-secret-0123456789abcdef";

// The runner creates and removes this folder. A bare `playwright test -c` would leave one behind
// (even with --list), so this config only loads through `pnpm verify`.
const DB_ROOT = process.env.VERIFY_DB_ROOT;
const RUN_DIR = process.env.VERIFY_RUN_DIR;
if (!DB_ROOT || !RUN_DIR) {
  throw new Error("Run this through `pnpm verify` (extra arguments go to Playwright).");
}

export default defineConfig({
  testDir: ".",
  testMatch: "journey.spec.ts",
  outputDir: path.join(RUN_DIR, "playwright"),
  // One worker, phone then laptop: the dev server compiles each route once and both runs share it.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  // The journey runs every flow in one test per viewport; #52 added four steps.
  timeout: 420_000,
  // Link autofill's pretend shop (e2e/fixture-shop.ts) serves the product pictures.
  use: { baseURL, trace: "retain-on-failure", launchOptions: { args: [HOST_RESOLVER_ARG] } },
  projects: [
    {
      name: "phone",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "laptop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: `pnpm exec next dev --port ${PORT}`,
    // The repo root (the runner starts from it), not this folder, which has no app directory.
    cwd: process.cwd(),
    url: `${baseURL}/sign-in`,
    // Never drive a server we didn't start: it may serve stale code or hold someone's data.
    reuseExistingServer: false,
    env: {
      // Empty, not unset: Next.js never fills a variable that is already set from .env files.
      DATABASE_URL: "",
      PGLITE_DATA_DIR: path.join(DB_ROOT, "db"),
      AUTH_TEST_MODE: "1",
      AUTH_SECRET: VERIFY_AUTH_SECRET,
    },
    timeout: 180_000,
  },
});
