import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEV_IMAGE, redact, smoke } from "./smoke-prod.mjs";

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
          /turned away by Vercel's deployment protection: VERCEL_AUTOMATION_BYPASS_SECRET is not set$/,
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

/** A local server answering every request with `handle`, which sees the bypass header sent. */
async function stubSite(handle: (path: string, bypass: string, res: ServerResponse) => void) {
  const server = createServer((req, res) => {
    const bypass = String(req.headers["x-vercel-protection-bypass"] ?? "");
    handle(new URL(req.url ?? "/", "http://stub").pathname, bypass, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Serves `answer` (a Response) through `res`. */
function send(res: ServerResponse, answer: Response) {
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  void answer.text().then((text) => res.end(text));
}

describe("smoke against a site that reflects the bypass header", () => {
  // Characters that URL encoding changes, so an encoded echo differs from the raw secret.
  const SECRET = "Byp4ss/secret+with=odd&chars 0123456789xyz";

  it("prints neither the secret nor its encoded or partial forms, from a redirect or a body", async () => {
    // Review of #108: a reflected `Location` was printed raw.
    const site = await stubSite((path, bypass, res) => {
      const encoded = encodeURIComponent(bypass);
      if (path.startsWith("/test/")) {
        const location = `https://elsewhere.example.test/cb?raw=${bypass}&enc=${encoded}&head=${bypass.slice(0, 14)}&tail=${encoded.slice(-12)}&form=${new URLSearchParams({ s: bypass }).toString()}`;
        return redirect(res, location);
      }
      if (path === "/api/auth/providers") {
        // Reflected into the body, as provider ids the check prints.
        return send(
          res,
          Response.json({ google: {}, [bypass]: {}, [encoded]: {}, [bypass.slice(3, 15)]: {} }),
        );
      }
      if (path === "/sign-in") return send(res, new Response(`<p>${bypass}</p>`, { status: 500 }));
      send(res, respond(new URL(path, "http://stub"), "/sign-in"));
    });
    try {
      expect(await smoke(site.url, SECRET)).toBe(false);
      const out = printed();
      expect(out).toContain("elsewhere.example.test/cb?raw=[secret]");
      expect(out).toContain("[secret]");
      const encoded = encodeURIComponent(SECRET);
      for (const form of [
        SECRET,
        encoded,
        SECRET.slice(0, 14),
        SECRET.slice(3, 15),
        encoded.slice(-12),
      ]) {
        expect(out).not.toContain(form);
      }
      for (let i = 0; i + 8 <= SECRET.length; i++)
        expect(out).not.toContain(SECRET.slice(i, i + 8));
      for (let i = 0; i + 8 <= encoded.length; i++) {
        expect(out).not.toContain(encoded.slice(i, i + 8));
      }
    } finally {
      await site.close();
    }
  });

  it("redacts every encoded form and leaves other text alone", () => {
    const secret = "a b/c+d=e&f-123456";
    const encoded = encodeURIComponent(secret);
    expect(redact(`x ${secret} y`, secret)).toBe("x [secret] y");
    expect(redact(`x=${encoded}`, secret)).toBe("x=[secret]");
    expect(redact(`x=${encoded.toLowerCase()}`, secret)).toBe("x=[secret]");
    expect(redact(new URLSearchParams({ x: secret }).toString(), secret)).toBe("x=[secret]");
    expect(redact(encodeURIComponent(encoded), secret)).toBe("[secret]");
    expect(redact("status 404 for /dev/ui", secret)).toBe("status 404 for /dev/ui");
    expect(redact("anything", undefined)).toBe("anything");
    expect(redact("short abc here", "abc")).toBe("short [secret] here");
  });
});

describe("smoke against a protection page that answers 401 or 403", () => {
  const SECRET = "bypass-0123456789abcdefABCDEF";
  const message =
    /turned away by Vercel's deployment protection: VERCEL_AUTOMATION_BYPASS_SECRET is (wrong|not set)$/;

  /** Vercel's protection page as seen on this project's previews, with `status`. */
  function protectionPage(status: number, marker: "cookie" | "body") {
    return marker === "cookie"
      ? new Response("Unauthorized", {
          status,
          headers: { "set-cookie": "_vercel_sso_nonce=abc123; Path=/; Secure; HttpOnly" },
        })
      : new Response("<title>Protected by Vercel Authentication</title>", { status });
  }

  for (const status of [401, 403]) {
    for (const marker of ["cookie", "body"] as const) {
      it(`names the bypass secret for a ${status} protection page (${marker})`, async () => {
        // Review of #108: only the redirect form got the bypass-secret message.
        const site = await stubSite((path, bypass, res) =>
          send(
            res,
            bypass === SECRET
              ? respond(new URL(path, "http://stub"), "/sign-in")
              : protectionPage(status, marker),
          ),
        );
        try {
          expect(await smoke(site.url)).toBe(false);
          const fails = printed()
            .split("\n")
            .filter((line) => line.startsWith("FAIL"));
          expect(fails.length).toBeGreaterThan(5);
          for (const line of fails) expect(line).toMatch(message);
          vi.mocked(console.log).mockClear();
          expect(await smoke(site.url, "wrong-secret-42424242")).toBe(false);
          expect(printed()).toContain("VERCEL_AUTOMATION_BYPASS_SECRET is wrong");
          vi.mocked(console.log).mockClear();
          expect(await smoke(site.url, SECRET)).toBe(true);
        } finally {
          await site.close();
        }
      });
    }
  }

  it("keeps an app's own plain 401 or 403 as an ordinary failure", async () => {
    for (const status of [401, 403]) {
      const site = await stubSite((path, _bypass, res) =>
        path === "/sign-in"
          ? send(res, Response.json({ error: "Unauthorized" }, { status }))
          : send(res, respond(new URL(path, "http://stub"), "/sign-in")),
      );
      try {
        vi.mocked(console.log).mockClear();
        expect(await smoke(site.url, SECRET)).toBe(false);
        const out = printed();
        expect(out).toContain(
          `/sign-in returns 200 and offers Google sign-in, not the test form: status ${status}, expected 200`,
        );
        expect(out).not.toMatch(/deployment protection/);
      } finally {
        await site.close();
      }
    }
  });
});
