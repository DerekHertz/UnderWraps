import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
  vi.spyOn(console, "error").mockImplementation(() => {});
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

/** Everything the run printed, to stdout and stderr. */
function printed() {
  return [console.log, console.error].flatMap((f) => vi.mocked(f).mock.calls.flat()).join("\n");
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
      expect(printed()).toContain("request failed (TypeError");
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
    close: () => {
      server.closeAllConnections(); // Including a response a test left open.
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Serves `answer` (a Response) through `res`. */
function send(res: ServerResponse, answer: Response) {
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  void answer.text().then((text) => res.end(text));
}

/** Every form of `secret` a reflecting site might send back, and each 7-character piece of it. */
function secretForms(secret: string) {
  const base64 = Buffer.from(secret).toString("base64");
  const escaped = [...secret]
    .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .join("");
  const chunks: string[] = [];
  for (let i = 0; i < secret.length; i += 7) chunks.push(secret.slice(i, i + 7));
  return { base64, escaped, chunks, all: [secret, base64, escaped, ...chunks] };
}

describe("smoke against a site that reflects the bypass header", () => {
  it("prints no response text, so no reflected form of the secret can reach the output", async () => {
    // Review of #108 (round 2): a `Location` carrying the secret as base64, \uXXXX escapes or
    // 7-character chunks was printed. The fix prints no response text at all.
    const secret = randomBytes(24).toString("base64url");
    const site = await stubSite((path, bypass, res) => {
      const { base64, escaped, chunks, all } = secretForms(bypass);
      const body = all.join(" ");
      const cookie = [`echo=${bypass}`, `b64=${base64}`, `_vercel_sso_nonce_x=${chunks[0]}`];
      switch (path) {
        case "/test/seed-list":
          return redirect(
            res,
            `https://elsewhere.example.test/cb?raw=${bypass}&b64=${base64}&u=${escaped}&c=${chunks.join("/")}`,
          );
        case "/test/seed-family":
          return redirect(res, `/elsewhere/${bypass}/${chunks.join("-")}`);
        case "/api/health":
          return send(
            res,
            Response.json(
              { ok: true, db: bypass, schema: base64, note: escaped },
              { headers: { "set-cookie": cookie.join(", ") } },
            ),
          );
        case "/api/auth/providers":
          return send(res, Response.json(Object.fromEntries(all.map((form) => [form, {}]))));
        case "/sign-in":
          return send(res, new Response(body, { status: 500, headers: { "x-echo": bypass } }));
        case "/dev/ui":
          return send(
            res,
            new Response(body, { status: 403, headers: { "set-cookie": cookie.join(", ") } }),
          );
        default:
          return send(
            res,
            new Response(body, {
              status: 401,
              headers: { "set-cookie": `_vercel_sso_nonce=${bypass}`, location: escaped },
            }),
          );
      }
    });
    try {
      expect(await smoke(site.url, secret)).toBe(false);
      const out = printed();
      expect(out).toContain("Smoke checks FAILED.");
      const leaked = secretForms(secret).all.filter((form) => out.includes(form));
      expect(leaked.length).toBe(0);
    } finally {
      await site.close();
    }
  });

  it("prints a fixed 'request failed' with the error's name and code, never its message", async () => {
    const secret = randomBytes(24).toString("base64url");
    const { base64, escaped } = secretForms(secret);
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new TypeError(`fetch failed for ${base64}`), {
        cause: Object.assign(new Error(`connect refused ${escaped}`), { code: "ECONNREFUSED" }),
      });
    });
    expect(await smoke(SITE, secret)).toBe(false);
    const out = printed();
    // Booleans only: a failing assertion would print the captured output.
    expect(out.includes("request failed (TypeError, ECONNREFUSED)")).toBe(true);
    expect(secretForms(secret).all.filter((form) => out.includes(form)).length).toBe(0);
  });

  it("prints only fixed words for an error's name and code, never text that encodes the secret", async () => {
    // Review of #108 (round 3): a rejection carrying the secret in hex through `cause.code` (and a
    // name made of letters) matched the old patterns and was printed.
    const secret = randomBytes(12).toString("base64url");
    const hex = Buffer.from(secret).toString("hex");
    const letters = [...hex].map((c) => "abcdefghijklmnop"[parseInt(c, 16)]).join("");
    const name = `X${letters}`;
    const code = `E${hex.toUpperCase()}`;
    vi.stubGlobal("fetch", async () => {
      const error = new TypeError("fetch failed");
      error.name = name;
      throw Object.assign(error, { code, cause: Object.assign(new Error("x"), { code }) });
    });
    expect(await smoke(SITE, secret)).toBe(false);
    const out = printed().toLowerCase();
    // Booleans only: a failing assertion would print the captured output.
    const forms = [secret, hex, letters, code].map((form) => form.toLowerCase());
    expect(forms.some((form) => out.includes(form))).toBe(false);
    expect(out.includes("request failed (other, other)")).toBe(true);
  });

  it("prints a known name and code as written in the script's own table", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("x"), { code: "UND_ERR_CONNECT_TIMEOUT" }),
      });
    });
    expect(await smoke(SITE)).toBe(false);
    expect(printed().includes("request failed (TypeError, UND_ERR_CONNECT_TIMEOUT)")).toBe(true);
  });

  it("refuses to run with a bypass secret shorter than 16 characters", async () => {
    // Review of #108 (round 2): a one-character secret redacted that character from every line.
    let requests = 0;
    vi.stubGlobal("fetch", async (url: URL) => {
      requests++;
      return fakeSite("/sign-in")(url);
    });
    expect(await smoke(SITE, "x")).toBe(false);
    expect(requests).toBe(0);
    expect(printed()).toContain(
      "VERCEL_AUTOMATION_BYPASS_SECRET is shorter than 16 characters; no requests sent.",
    );
    expect(await smoke(SITE, "a".repeat(16))).toBe(true);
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

describe("pnpm smoke:prod as a command", () => {
  /**
   * Runs the script as `pnpm smoke:prod` does, on `url`, with `preload` (module source) run first.
   * Its stdout and stderr together, and its exit status.
   */
  function command(url: string, preload?: string) {
    const args = preload ? [`--import=data:text/javascript,${encodeURIComponent(preload)}`] : [];
    const run = spawnSync(
      process.execPath,
      [...args, path.join("scripts", "smoke-prod.mjs"), url],
      {
        encoding: "utf8",
        timeout: 30_000,
        env: { ...process.env, VERCEL_AUTOMATION_BYPASS_SECRET: "" },
      },
    );
    return { status: run.status, out: `${run.stdout}\n${run.stderr}` };
  }

  /** True when `out` shows the fixed failure line and nothing of an error. */
  function onlyFixedLine(out: string) {
    return (
      out.includes("smoke failed: internal error") && !/^\s+at /m.test(out) && !/Error\b/.test(out)
    );
  }

  it("prints one fixed line and no stack when the run throws, as for a mailto: URL", () => {
    // Review of #108 (round 3): a top-level rejection reached Node's default handler, which prints
    // the error's message and stack. `mailto:` parses as a URL, so it gets past the usage check
    // and throws inside the run, before any request.
    const run = command("mailto:someone@example.test");
    expect(run.status).toBe(1);
    expect(onlyFixedLine(run.out)).toBe(true);
  });

  it("prints the same fixed line for an unhandled rejection or an uncaught exception", () => {
    // No request leaves the process: the preload replaces fetch with one that never answers and
    // fails elsewhere, with text that must not be printed.
    const failures = [
      "Promise.reject(new Error('leak-zz-rejection'))",
      "setTimeout(() => { throw new Error('leak-zz-exception') })",
    ];
    for (const failure of failures) {
      const preload = `globalThis.fetch = async () => { ${failure}; return new Promise(() => {}) }`;
      const run = command("https://gifts.example.test", preload);
      expect(run.status).toBe(1);
      expect(onlyFixedLine(run.out)).toBe(true);
      expect(run.out.includes("leak-zz")).toBe(false);
    }
  });
});

describe("smoke against a protection page that answers 401 or 403", () => {
  const SECRET = "bypass-0123456789abcdefABCDEF";
  const message =
    /turned away by Vercel's deployment protection: VERCEL_AUTOMATION_BYPASS_SECRET is (wrong|not set)$/;

  for (const status of [401, 403]) {
    it(`names the bypass secret for a ${status} with Vercel's _vercel_sso_nonce cookie`, async () => {
      // Review of #108: only the redirect form got the bypass-secret message.
      const site = await stubSite((path, bypass, res) =>
        send(
          res,
          bypass === SECRET
            ? respond(new URL(path, "http://stub"), "/sign-in")
            : new Response("Unauthorized", {
                status,
                headers: { "set-cookie": "_vercel_sso_nonce=abc123; Path=/; Secure; HttpOnly" },
              }),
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

  it("keeps an app's own 401 or 403 as an ordinary failure, whatever its body says", async () => {
    // Review of #108 (round 2): a 403 whose body linked to notvercel.com/sso-api was blamed on
    // Vercel. Protection is now told from the cookie's exact name only, never from the body.
    const answers = [
      () => Response.json({ error: "Unauthorized" }, { status: 401 }),
      () => new Response('<a href="https://notvercel.com/sso-api">sign in</a>', { status: 403 }),
      () => new Response("<title>Protected by Vercel Authentication</title>", { status: 401 }),
      () =>
        new Response("Unauthorized", {
          status: 403,
          headers: { "set-cookie": "x_vercel_sso_nonce=abc; Path=/, _vercel_sso_nonce_2=abc" },
        }),
    ];
    for (const answer of answers) {
      const site = await stubSite((path, _bypass, res) =>
        path === "/sign-in"
          ? send(res, answer())
          : send(res, respond(new URL(path, "http://stub"), "/sign-in")),
      );
      try {
        vi.mocked(console.log).mockClear();
        const status = answer().status;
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

  /** Whether every check of a run against a site answering `answer` was blamed on protection. */
  async function blamedOnProtection(answer: () => Response) {
    vi.stubGlobal("fetch", async () => answer());
    vi.mocked(console.log).mockClear();
    expect(await smoke(SITE, SECRET)).toBe(false);
    const fails = printed()
      .split("\n")
      .filter((line) => line.startsWith("FAIL"));
    if (fails.every((line) => message.test(line))) return true;
    expect(fails.some((line) => message.test(line))).toBe(false);
    return false;
  }

  it("matches the _vercel_sso_nonce cookie by its exact name, the text before the first '='", async () => {
    // Review of #108 (round 3): `_vercel_sso_nonceX` with no `=` was read as `_vercel_sso_nonce`.
    const with401 = (cookie: string) => () =>
      new Response("Unauthorized", { status: 401, headers: { "set-cookie": cookie } });
    expect(await blamedOnProtection(with401("_vercel_sso_nonceX"))).toBe(false);
    expect(await blamedOnProtection(with401("_vercel_sso_nonce"))).toBe(false);
    expect(await blamedOnProtection(with401("_vercel_sso_nonceX=abc; Path=/"))).toBe(false);
    expect(await blamedOnProtection(with401("_vercel_sso_nonce=abc; Path=/"))).toBe(true);
    expect(await blamedOnProtection(with401(" _vercel_sso_nonce =abc"))).toBe(true);
  });

  it("takes a redirect as Vercel's sign-in only on https://vercel.com at the default port", async () => {
    // Review of #108 (round 3): vercel.com on another port, or over http, was accepted.
    const to = (location: string) => () =>
      new Response(null, { status: 302, headers: { location } });
    expect(await blamedOnProtection(to("https://vercel.com:8443/sso-api?x=1"))).toBe(false);
    expect(await blamedOnProtection(to("http://vercel.com/sso-api?x=1"))).toBe(false);
    expect(await blamedOnProtection(to("https://vercel.com.evil.test/sso-api"))).toBe(false);
    expect(await blamedOnProtection(to("https://vercel.com/sso-api?x=1"))).toBe(true);
    expect(await blamedOnProtection(to("https://vercel.com:443/sso-api?x=1"))).toBe(true);
  });

  it("finishes within its timeout when a 401 sends headers and 'Unauthorized' and holds the stream open", async () => {
    // Review of #108 (round 2): the protection check read the whole body, so a response that kept
    // its stream open hung the run.
    const site = await stubSite((_path, _bypass, res) => {
      res.writeHead(401, { "content-type": "text/plain" });
      res.write("Unauthorized");
    });
    try {
      const run = smoke(site.url, SECRET, { timeoutMs: 300 });
      const settled = await Promise.race([
        run.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 5_000)),
      ]);
      expect(settled).toBe(true);
      expect(await run).toBe(false);
      expect(printed()).toContain("/api/health returns 200");
    } finally {
      await site.close();
    }
  });

  it("stops reading a body past its size cap", async () => {
    const site = await stubSite((path, _bypass, res) => {
      if (path !== "/api/health")
        return send(res, respond(new URL(path, "http://stub"), "/sign-in"));
      res.writeHead(200, { "content-type": "application/json" });
      res.write(`{"ok":true,"db":"up","schema":"match","pad":"`);
      const chunk = "x".repeat(64 * 1024);
      const pump = () => {
        while (res.write(chunk));
        res.once("drain", pump);
      };
      pump();
    });
    try {
      const run = smoke(site.url, SECRET, { timeoutMs: 10_000 });
      const settled = await Promise.race([
        run.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 5_000)),
      ]);
      expect(settled).toBe(true);
      expect(printed()).toContain("response body over the size limit");
    } finally {
      await site.close();
    }
  });
});
