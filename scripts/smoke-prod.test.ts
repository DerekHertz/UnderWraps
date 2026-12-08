import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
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
    case "/api/health":
      return Response.json({ ok: true, db: "up", schema: "match" });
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
  vi.stubEnv("VERCEL_AUTOMATION_BYPASS_SECRET", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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

describe("smoke /api/health", () => {
  it("passes only a 200 with the database up and the schema matching", async () => {
    const answers: [number, unknown][] = [
      [503, { ok: false, db: "down", schema: "unknown" }],
      [503, { ok: false, db: "up", schema: "behind" }],
      [503, { ok: false, db: "up", schema: "ahead" }],
      [200, { ok: true, db: "up", schema: "behind" }],
      [200, { ok: false, db: "up", schema: "match" }],
      [200, "not json"],
      [404, null],
    ];
    for (const [status, body] of answers) {
      vi.stubGlobal("fetch", async (url: URL) => {
        if (url.pathname !== "/api/health") return fakeSite("/sign-in")(url);
        return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
      });
      expect(await smoke(SITE), JSON.stringify([status, body])).toBe(false);
    }
  });
});

/**
 * A local site behind a stand-in for Vercel Authentication: a request without `secret` in
 * x-vercel-protection-bypass is sent to vercel.com/sso-api, as Vercel does. Records each request's
 * headers.
 */
async function protectedSite(secret: string) {
  const seen: IncomingHttpHeaders[] = [];
  const server = createServer((req, res) => {
    seen.push(req.headers);
    if (req.headers["x-vercel-protection-bypass"] !== secret) {
      const back = encodeURIComponent(`https://gift-app-abc123.vercel.app${req.url}`);
      return redirect(res, `https://vercel.com/sso-api?url=${back}&nonce=n0nce`);
    }
    const url = new URL(req.url ?? "/", "http://stub");
    if (url.pathname.startsWith("/test/")) return redirect(res, "/sign-in");
    const answer = respond(url, "/sign-in");
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    void answer.text().then((text) => res.end(text));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function redirect(res: ServerResponse, location: string) {
  res.writeHead(302, { location }).end();
}

function printed() {
  return vi.mocked(console.log).mock.calls.flat().join("\n");
}

describe("smoke against a deployment behind Vercel Authentication", () => {
  const SECRET = "bypass-0123456789abcdefABCDEF";

  it("sends the bypass secret from the environment on every request, and never prints it", async () => {
    const site = await protectedSite(SECRET);
    try {
      vi.stubEnv("VERCEL_AUTOMATION_BYPASS_SECRET", SECRET);
      expect(await smoke(site.url)).toBe(true);
      expect(site.seen.length).toBeGreaterThan(5);
      for (const headers of site.seen) expect(headers["x-vercel-protection-bypass"]).toBe(SECRET);
      expect(printed()).not.toContain(SECRET);
      expect(printed()).toContain("All smoke checks passed.");
    } finally {
      await site.close();
    }
  });

  it("sends no bypass header when the secret is not set", async () => {
    const site = await protectedSite(SECRET);
    try {
      expect(await smoke(site.url)).toBe(false);
      for (const headers of site.seen)
        expect(headers).not.toHaveProperty("x-vercel-protection-bypass");
    } finally {
      await site.close();
    }
  });

  it("fails every check with a clear message when redirected to Vercel's sign-in", async () => {
    const site = await protectedSite(SECRET);
    try {
      expect(await smoke(site.url)).toBe(false);
      const lines = printed()
        .split("\n")
        .filter((line) => line.startsWith("FAIL"));
      expect(lines.length).toBe(site.seen.length);
      for (const line of lines) {
        expect(line).toMatch(
          /redirected to Vercel's sign-in: VERCEL_AUTOMATION_BYPASS_SECRET is not set$/,
        );
      }

      vi.mocked(console.log).mockClear();
      const wrong = "wrong-secret-9876543210";
      expect(await smoke(site.url, wrong)).toBe(false);
      expect(printed()).toContain("VERCEL_AUTOMATION_BYPASS_SECRET is wrong");
      expect(printed()).not.toContain(wrong);
      // The sign-in URL names the deployment and a nonce; none of it is printed either.
      expect(printed()).not.toContain("sso-api");
      expect(printed()).toContain("Smoke checks FAILED.");
    } finally {
      await site.close();
    }
  });

  it("keeps a secret fetch refuses out of the error it prints", async () => {
    const site = await protectedSite(SECRET);
    try {
      const bad = "secret-with\nnewline-5555";
      expect(await smoke(site.url, bad)).toBe(false);
      expect(printed()).toContain("request failed:");
      expect(printed()).not.toContain("secret-with");
      expect(printed()).not.toContain("newline-5555");
      expect(site.seen).toHaveLength(0);
    } finally {
      await site.close();
    }
  });
});
