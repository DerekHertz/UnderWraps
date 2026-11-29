import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEV_IMAGE, smoke } from "./smoke-prod.mjs";

const SITE = "https://gifts.example.test";

/**
 * A site that passes every check, with the /test/* routes redirecting to `seedRedirect`, except
 * that the paths in `leaks` answer 200.
 */
function fakeSite(seedRedirect: string, leaks: string[] = []) {
  return async (url: URL) => {
    const res = leaks.includes(url.pathname) ? new Response("leaked") : respond(url, seedRedirect);
    Object.defineProperty(res, "url", { value: url.href }); // As fetch sets it.
    return res;
  };
}

function respond(url: URL, seedRedirect: string): Response {
  switch (url.pathname) {
    case "/sign-in":
      return new Response("<button>Continue with Google</button>");
    case "/api/auth/providers":
      return Response.json({ google: {} });
    case "/test/seed-list":
    case "/test/seed-family":
      return new Response(null, { status: 307, headers: { location: seedRedirect } });
    default:
      return new Response(null, { status: 404 });
  }
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("smoke", () => {
  it("passes a seed route that redirects to this site's /sign-in", async () => {
    vi.stubGlobal("fetch", fakeSite("/sign-in?callbackUrl=%2Ftest%2Fseed-list"));
    expect(await smoke(SITE)).toBe(true);
    vi.stubGlobal("fetch", fakeSite(`${SITE}/sign-in`));
    expect(await smoke(SITE)).toBe(true);
  });

  it("fails when either test-only route is served", async () => {
    for (const path of ["/test/seed-list", "/test/seed-family"]) {
      vi.stubGlobal("fetch", fakeSite("/sign-in", [path]));
      expect(await smoke(SITE), path).toBe(false);
    }
  });

  it("fails a seed route that redirects to another origin's /sign-in", async () => {
    // Review of #40: a cross-origin /sign-in redirect passed.
    vi.stubGlobal("fetch", fakeSite("https://elsewhere.example.test/sign-in"));
    expect(await smoke(SITE)).toBe(false);
  });

  it("fails a relative seed redirect that a browser would resolve to /test/sign-in", async () => {
    // Review of #40: `Location: sign-in` was resolved against the origin, not the request URL.
    vi.stubGlobal("fetch", fakeSite("sign-in"));
    expect(await smoke(SITE)).toBe(false);
  });

  it("fails if the gallery is gated but an existing gallery image is public", async () => {
    // Review of #76: /dev/img gates itself, apart from the /dev pages, and smoke:prod never asked.
    vi.stubGlobal("fetch", fakeSite("/sign-in", [DEV_IMAGE]));
    expect(await smoke(SITE)).toBe(false);
  });

  it("fails if the gallery itself is public", async () => {
    vi.stubGlobal("fetch", fakeSite("/sign-in", ["/dev/ui"]));
    expect(await smoke(SITE)).toBe(false);
  });

  it("asks for a photo the gallery really serves, so a 404 means gated, not missing", () => {
    const name = DEV_IMAGE.replace(/^\/dev\/img\//, "");
    expect(name).toMatch(/^[a-z-]+\.jpg$/); // What the handler accepts at all.
    expect(existsSync(path.join("mockups", "under-wraps-r2", "_shared", "img", name))).toBe(true);
    const fixtures = readFileSync(path.join("src", "app", "dev", "ui", "fixtures.ts"), "utf8");
    expect(fixtures).toContain(`img("${name.replace(/\.jpg$/, "")}")`);
  });
});
