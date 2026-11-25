import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import config from "./next.config";

// The environment `NODE_ENV=test AUTH_TEST_MODE=1 pnpm build` hands next.config.ts.
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("AUTH_TEST_MODE", "1");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("GIFT_DEV_UI", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("next.config.ts", () => {
  it("fails a production build or server with AUTH_TEST_MODE=1, even when NODE_ENV=test", () => {
    // Review of #40: `NODE_ENV=test AUTH_TEST_MODE=1 pnpm build` succeeded.
    for (const phase of [PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER]) {
      expect(() => config(phase), phase).toThrow(
        "- AUTH_TEST_MODE must not be set in a production build",
      );
    }
  });

  it("keeps test-mode `next dev` working", () => {
    expect(config(PHASE_DEVELOPMENT_SERVER).env).toEqual({ GIFT_PRODUCTION_BUILD: "" });
  });

  it("marks a production build, so the built app keeps test sign-in off", () => {
    vi.stubEnv("AUTH_TEST_MODE", "");
    expect(config(PHASE_PRODUCTION_BUILD).env).toEqual({ GIFT_PRODUCTION_BUILD: "1" });
  });
});
