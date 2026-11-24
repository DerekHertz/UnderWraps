import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // Node by default (e.g. src/db). Component tests can opt into a DOM with
    // a `// @vitest-environment jsdom` docblock once jsdom is added (#10).
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
