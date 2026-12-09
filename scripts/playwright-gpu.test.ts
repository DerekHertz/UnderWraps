import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Use = { launchOptions?: { args?: string[]; ignoreDefaultArgs?: boolean | string[] } };
type Config = { use?: Use; projects?: { name?: string; use?: Use }[] };

let config: Config;
const saved = process.env.E2E_DB_ROOT;

beforeAll(async () => {
  process.env.E2E_DB_ROOT = "unused-by-this-test";
  config = (await import("../playwright.config")).default as Config;
});

afterAll(() => {
  if (saved === undefined) delete process.env.E2E_DB_ROOT;
  else process.env.E2E_DB_ROOT = saved;
});

const launches = () => [config.use, ...(config.projects ?? []).map((p) => p.use)];

describe("Playwright Chromium launch args", () => {
  it("never uses SwiftShader or --disable-gpu", () => {
    const args = launches().flatMap((use) => use?.launchOptions?.args ?? []);
    expect(args.length).toBeGreaterThan(0);
    expect(args.filter((a) => /swiftshader|^--disable-gpu/i.test(a))).toEqual([]);
  });
});
