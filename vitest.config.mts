import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Tests run server code directly, outside React Server Components.
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    // next-auth imports next/headers; inlining it lets tests fake the request (src/auth).
    server: { deps: { inline: ["next-auth"] } },
    // Node by default (e.g. src/db). Component tests can opt into a DOM with
    // a `// @vitest-environment jsdom` docblock once jsdom is added (#10).
    environment: "node",
    // Local runs share a desktop (even with CI=1): two workers unless GitHub Actions or `--maxWorkers`.
    maxWorkers: process.env.GITHUB_ACTIONS ? undefined : 2,
    // e2e/*.test.ts are unit tests of e2e helpers; Playwright runs only e2e/*.spec.ts.
    include: [
      "src/**/*.test.{ts,tsx}",
      "scripts/**/*.test.ts",
      "e2e/**/*.test.ts",
      "verify/**/*.test.ts",
      "next.config.test.ts",
    ],
  },
});
