import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { assertValidEnv } from "./src/env";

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

/**
 * Fails `next build` and `next start` on a misconfigured environment, so a Vercel deploy that is
 * missing a variable never goes live. On Vercel the build is the gate: a deployment keeps the
 * environment it was built with.
 *
 * A production build is known by the phase Next.js passes in, never by NODE_ENV, which the shell
 * can set to anything. GIFT_PRODUCTION_BUILD is inlined into the bundle at build time, so a built
 * app keeps test sign-in off whatever environment it later runs with (src/auth/test-mode.ts).
 */
export default function config(phase: string): NextConfig {
  const productionBuild = phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER;
  assertValidEnv(process.env, { productionBuild });
  return { ...nextConfig, env: { GIFT_PRODUCTION_BUILD: productionBuild ? "1" : "" } };
}
