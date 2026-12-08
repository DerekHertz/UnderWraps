// Usage: pnpm smoke:prod <url>
// Read-only checks that a deployed build is the production one: its database is up and migrated
// for this build, sign-in works, offers Google only, and the dev gallery and test-only routes are
// not served. Sends GET requests only.
//
// A deployment URL behind Vercel Authentication needs VERCEL_AUTOMATION_BYPASS_SECRET (Protection
// Bypass for Automation) in the environment: it goes on every request as a header. Every line this
// prints passes through redact(), so a site that reflects the header back can't get it printed.
import { pathToFileURL } from "node:url";

/** Null when `res` (for `path`) is a 404 or a redirect to this site's /sign-in, else what it is. */
function notServed(res, origin, path) {
  if (res.status === 404) return null;
  const location = res.headers.get("location") ?? "";
  // Resolve as a browser does: against the URL requested, so `Location: sign-in` from
  // /test/seed-list means /test/sign-in.
  const target = new URL(location, res.url);
  if (
    res.status >= 300 &&
    res.status < 400 &&
    target.origin === origin &&
    target.pathname === "/sign-in"
  ) {
    return null;
  }
  return `status ${res.status}${location ? ` to ${location}` : ""} for ${path}, expected 404 or a redirect to ${origin}/sign-in`;
}

/**
 * A product photo the /dev gallery really shows (src/app/dev/ui/fixtures.ts), served by
 * src/app/dev/img/[name]/route.ts. That handler checks the gallery's gate on its own, apart from the
 * /dev pages' shared layout, so it gets its own check, with a file that exists.
 */
export const DEV_IMAGE = "/dev/img/dutch-oven.jpg";

/**
 * Each check is a GET and a verdict on its response and the site's origin: null when it passes,
 * else what went wrong.
 */
const CHECKS = [
  {
    name: "/api/health returns 200 with the database up and its schema matching this build",
    path: "/api/health",
    verdict: async (res) => {
      const body = await res.json().catch(() => null);
      const db = word(body?.db);
      const schema = word(body?.schema);
      if (res.status === 200 && body?.ok === true && db === "up" && schema === "match") return null;
      return `status ${res.status}, db ${db}, schema ${schema}; expected 200, db up, schema match`;
    },
  },
  {
    name: "/sign-in returns 200 and offers Google sign-in, not the test form",
    path: "/sign-in",
    verdict: async (res) => {
      if (res.status !== 200) return `status ${res.status}, expected 200`;
      const html = await res.text();
      if (!html.includes("Continue with Google")) return "no Google sign-in button";
      if (html.includes('aria-label="Test sign-in"')) return "the test sign-in form is on the page";
      return null;
    },
  },
  {
    name: "/api/auth/providers lists Google only",
    path: "/api/auth/providers",
    verdict: async (res) => {
      if (res.status !== 200) return `status ${res.status}, expected 200`;
      const ids = Object.keys(await res.json()).sort();
      return ids.join(",") === "google"
        ? null
        : `providers are [${ids.join(", ")}], expected [google]`;
    },
  },
  {
    name: "/dev/ui returns 404",
    path: "/dev/ui",
    verdict: async (res) => (res.status === 404 ? null : `status ${res.status}, expected 404`),
  },
  {
    name: `${DEV_IMAGE} (a gallery photo that exists) returns 404`,
    path: DEV_IMAGE,
    verdict: async (res) => (res.status === 404 ? null : `status ${res.status}, expected 404`),
  },
  // /test/* is not a public path, so a signed-out visitor is sent to /sign-in before the route's
  // own 404 (src/proxy.ts). Either answer proves only that a signed-out visitor never reaches a
  // test-only route; the first two checks are what prove test sign-in is off.
  ...["/test/seed-list", "/test/seed-family"].map((path) => ({
    name: `${path} is not served signed out (404, or a redirect to this site's /sign-in)`,
    path,
    verdict: (res, origin) => notServed(res, origin, path),
  })),
];

/** A health field as the site sent it, if it is one plain word, so a reply can't fill the log. */
function word(value) {
  return typeof value === "string" && /^[a-z]{1,16}$/.test(value) ? value : "(none)";
}

/**
 * True when Vercel's Deployment Protection, not the app, turned the request away. Vercel
 * Authentication sends a visitor it doesn't let in to sign in at vercel.com/sso-api. Vercel documents
 * a 401 for a non-browser request to a password-protected deployment, but no header or body that
 * names the protection, so a 401 or 403 counts only with what Vercel's protection page sends (seen on
 * this project's previews, 2026-12-08): its _vercel_sso_nonce cookie, its "Protected by Vercel"
 * text, or a link to vercel.com/sso-api. The app sends none of these, so its own 401 or 403 is
 * judged by the check as usual.
 */
async function isVercelProtection(res) {
  if (res.status >= 300 && res.status < 400) {
    const location = URL.parse(res.headers.get("location") ?? "", res.url);
    return location?.hostname === "vercel.com" && location.pathname.startsWith("/sso-api");
  }
  if (res.status !== 401 && res.status !== 403) return false;
  if (/(^|[\s,])_vercel_sso_nonce=/.test(res.headers.get("set-cookie") ?? "")) return true;
  const body = await res
    .clone()
    .text()
    .catch(() => "");
  return /Protected by Vercel|vercel\.com\/sso-api/i.test(body.slice(0, 16_384));
}

/** Shortest run of the secret's characters that redact() removes on its own (or all of it). */
const PARTIAL_MIN = 8;

/**
 * `text` with `secret` removed: as sent, URL-encoded (either hex case, `+` for spaces, twice
 * over), and any run of at least PARTIAL_MIN characters of one of those forms, so a truncated
 * echo is caught too. Everything the smoke checks print goes through here.
 */
export function redact(text, secret) {
  const out = String(text);
  if (!secret) return out;
  const encoded = encodeURIComponent(secret);
  const forms = new Set([
    secret,
    encoded,
    encoded.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()),
    new URLSearchParams({ s: secret }).toString().slice(2),
    encodeURIComponent(encoded),
  ]);
  const min = Math.min(PARTIAL_MIN, secret.length);
  let result = "";
  for (let i = 0; i < out.length;) {
    let longest = 0;
    for (const form of forms) {
      let end = i + min;
      if (end > out.length || !form.includes(out.slice(i, end))) continue;
      while (end < out.length && form.includes(out.slice(i, end + 1))) end++;
      longest = Math.max(longest, end - i);
    }
    if (longest) {
      result += "[secret]";
      i += longest;
    } else {
      result += out[i++];
    }
  }
  return result;
}

/**
 * Runs every check against `baseUrl` and prints one line each. Resolves to true when all pass.
 * `bypassSecret` is sent as x-vercel-protection-bypass on every request and never printed.
 */
export async function smoke(baseUrl, bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
  const say = (line) => console.log(redact(line, bypassSecret));
  const origin = new URL(baseUrl).origin;
  const headers = bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {};
  const protectionProblem = `turned away by Vercel's deployment protection: VERCEL_AUTOMATION_BYPASS_SECRET is ${bypassSecret ? "wrong" : "not set"}`;
  say(`Smoke checks against ${origin}`);
  let ok = true;
  for (const check of CHECKS) {
    let problem;
    try {
      const res = await fetch(new URL(check.path, origin), { redirect: "manual", headers });
      problem = (await isVercelProtection(res))
        ? protectionProblem
        : await check.verdict(res, origin);
    } catch (error) {
      problem = `request failed: ${error?.message ?? error}`;
    }
    say(`${problem ? "FAIL" : "PASS"}  ${check.name}${problem ? `: ${problem}` : ""}`);
    ok &&= !problem;
  }
  say(ok ? "All smoke checks passed." : "Smoke checks FAILED.");
  return ok;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.argv[2];
  if (!url || !URL.canParse(url)) {
    console.error("Usage: pnpm smoke:prod <url>, e.g. pnpm smoke:prod https://gift-app.vercel.app");
    process.exit(2);
  }
  process.exit((await smoke(url)) ? 0 : 1);
}
