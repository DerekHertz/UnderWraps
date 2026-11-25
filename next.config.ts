import type { NextConfig } from "next";
import { assertValidEnv } from "./src/env";

// Fails `next build` (and `next start`) on a misconfigured environment, so a Vercel deploy that is
// missing a variable never goes live. On Vercel the build is the gate: a deployment keeps the
// environment it was built with.
assertValidEnv(process.env);

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite loads its wasm and data files with `new URL(..., import.meta.url)`, which breaks when
  // bundled ("path argument ... Received an instance of URL"), so Node loads it from node_modules.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
