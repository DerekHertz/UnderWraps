// Usage: pnpm smoke:prod <url>
// Read-only checks that a deployed build is the production one: its database is up and migrated
// for this build, sign-in works, offers Google only, and the dev gallery and test-only routes are
// not served. Sends GET requests only.
//
// A deployment URL behind Vercel Authentication needs VERCEL_AUTOMATION_BYPASS_SECRET (Protection
// Bypass for Automation) in the environment: it goes on every request as a header, never printed.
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

/** Vercel Authentication sends a visitor it doesn't let in to sign in at vercel.com/sso-api. */
function isVercelSignIn(res) {
  if (res.status < 300 || res.status >= 400) return false;
  const location = URL.parse(res.headers.get("location") ?? "", res.url);
  return location?.hostname === "vercel.com" && location.pathname.startsWith("/sso-api");
}

/**
 * Runs every check against `baseUrl` and prints one line each. Resolves to true when all pass.
 * `bypassSecret` is sent as x-vercel-protection-bypass on every request and never printed.
 */
export async function smoke(baseUrl, bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
  const origin = new URL(baseUrl).origin;
  const headers = bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {};
  const signInProblem = `redirected to Vercel's sign-in: VERCEL_AUTOMATION_BYPASS_SECRET is ${bypassSecret ? "wrong" : "not set"}`;
  console.log(`Smoke checks against ${origin}`);
  let ok = true;
  for (const check of CHECKS) {
    let problem;
    try {
      const res = await fetch(new URL(check.path, origin), { redirect: "manual", headers });
      problem = isVercelSignIn(res) ? signInProblem : await check.verdict(res, origin);
    } catch (error) {
      // fetch quotes a header value it refuses, so the secret never reaches the message.
      const message = bypassSecret
        ? error.message.replaceAll(bypassSecret, "[secret]")
        : error.message;
      problem = `request failed: ${message}`;
    }
    console.log(`${problem ? "FAIL" : "PASS"}  ${check.name}${problem ? `: ${problem}` : ""}`);
    ok &&= !problem;
  }
  console.log(ok ? "All smoke checks passed." : "Smoke checks FAILED.");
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
