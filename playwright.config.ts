import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { HOST_RESOLVER_ARG } from "./e2e/fixture-shop";
import {
  CAP_PORT,
  CAP_URL,
  PORT,
  PROD_SESSIONS_PORT,
  PROD_SESSIONS_URL,
  TEST_AUTH_PORT,
  TEST_AUTH_URL,
} from "./e2e/servers";

const baseURL = `http://localhost:${PORT}`;

// Throwaway value so Auth.js can sign cookies in e2e. Not a real secret; never used outside tests.
const E2E_AUTH_SECRET = "e2e-only-not-a-secret-0123456789abcdef";

// Each run's servers get fresh PGlite databases in a new temp folder, whatever DATABASE_URL or
// PGLITE_DATA_DIR say in the shell or .env files: the e2e suite writes fake users and sessions.
// Workers load this config too; they inherit the folder through the environment.
process.env.E2E_DB_ROOT ??= mkdtempSync(path.join(tmpdir(), "gift-app-e2e-"));
function disposableDb(name: string) {
  // Empty, not unset: Next.js never fills a variable that is already set from .env files.
  return { DATABASE_URL: "", PGLITE_DATA_DIR: path.join(process.env.E2E_DB_ROOT!, name) };
}

export default defineConfig({
  testDir: "./e2e",
  // Specs only: e2e/*.test.ts are vitest unit tests of the helpers here (e2e/warm-up.test.ts).
  testMatch: "**/*.spec.ts",
  // Compiles the test sign-in server's routes before the first test (e2e/warm-up.ts).
  globalSetup: "./e2e/warm-up.ts",
  fullyParallel: true,
  // Local runs share a desktop (even with CI=1): one worker unless GitHub Actions or `--workers`.
  workers: process.env.GITHUB_ACTIONS ? undefined : 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    // Link autofill's pretend shop (e2e/fixture-shop.ts) serves the product pictures.
    launchOptions: { args: [HOST_RESOLVER_ARG] },
  },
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
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  // Test the production build, same as CI. Always builds and starts a fresh server;
  // if something already listens on the port, Playwright errors instead of testing
  // stale code. Opt in to reuse with E2E_REUSE_SERVER=1 (you own keeping it current).
  webServer: [
    {
      command: `pnpm build && pnpm start --port ${PORT}`,
      url: baseURL,
      reuseExistingServer: process.env.E2E_REUSE_SERVER === "1",
      env: {
        ...disposableDb("start"),
        // A production build refuses AUTH_TEST_MODE (src/env.ts), even one from .env.local.
        AUTH_TEST_MODE: "",
        // Build the /dev design gallery into this production build so e2e can test it (src/app/dev/gate.ts).
        GIFT_DEV_UI: "1",
        AUTH_SECRET: E2E_AUTH_SECRET,
        // `next start` on localhost: Vercel sets this up itself in production.
        AUTH_TRUST_HOST: "1",
      },
      timeout: 180_000,
    },
    {
      // The same production build, signed in (#97): e2e/prod-seed.ts writes families with sessions
      // into its own database, then it starts (e2e/prod-sessions.ts). Playwright starts these
      // servers in order, so the build above is done by then.
      command: `node --conditions=react-server --import tsx e2e/prod-seed.ts && pnpm start --port ${PROD_SESSIONS_PORT}`,
      url: `${PROD_SESSIONS_URL}/sign-in`,
      reuseExistingServer: process.env.E2E_REUSE_SERVER === "1",
      env: {
        ...disposableDb("start-sessions"),
        AUTH_TEST_MODE: "",
        AUTH_SECRET: E2E_AUTH_SECRET,
        AUTH_TRUST_HOST: "1",
      },
      timeout: 180_000,
    },
    {
      // The same production build at the family cap (DER-89): e2e/cap-seed.ts fills its own
      // database to FAMILY_CAP and seeds the cap spec's sessions. E2E_FAMILY_CAP is set so the spec
      // shows this server, with test sign-in off, still applies FAMILY_CAP; the production-build
      // rule itself is proven in src/family/cap.test.ts (familyCap).
      command: `node --conditions=react-server --import tsx e2e/cap-seed.ts && pnpm start --port ${CAP_PORT}`,
      url: `${CAP_URL}/sign-in`,
      reuseExistingServer: process.env.E2E_REUSE_SERVER === "1",
      env: {
        ...disposableDb("start-cap"),
        AUTH_TEST_MODE: "",
        AUTH_SECRET: E2E_AUTH_SECRET,
        AUTH_TRUST_HOST: "1",
        E2E_FAMILY_CAP: "100000",
      },
      timeout: 180_000,
    },
    {
      // Test sign-in for e2e/auth.spec.ts (see e2e/servers.ts). next dev writes to .next/dev, so it
      // runs alongside the production build above.
      command: `pnpm exec next dev --port ${TEST_AUTH_PORT}`,
      url: `${TEST_AUTH_URL}/sign-in`,
      reuseExistingServer: process.env.E2E_REUSE_SERVER === "1",
      env: {
        ...disposableDb("dev"),
        AUTH_TEST_MODE: "1",
        AUTH_SECRET: E2E_AUTH_SECRET,
        // A whole run creates more families than FAMILY_CAP; the cap spec has its own server.
        E2E_FAMILY_CAP: "100000",
      },
      timeout: 180_000,
    },
  ],
});
