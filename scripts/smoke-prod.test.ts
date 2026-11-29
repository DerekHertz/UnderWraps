import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { smoke } from "./smoke-prod.mjs";

const SITE = "https://gifts.example.test";

/** A site that passes every check, with the /test/* routes redirecting to `seedRedirect`. */
function fakeSite(seedRedirect: string, served: string[] = []) {
  return async (url: URL) => {
    const res = served.includes(url.pathname)
      ? Response.json({ served: true })
      : respond(url, seedRedirect);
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
});
