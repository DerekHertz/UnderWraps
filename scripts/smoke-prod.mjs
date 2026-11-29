// Usage: pnpm smoke:prod <url>
// Read-only checks that a deployed build is the production one: sign-in works, offers Google only,
// and the dev gallery and test-only routes are not served. Sends GET requests only.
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

/** Runs every check against `baseUrl` and prints one line each. Resolves to true when all pass. */
export async function smoke(baseUrl) {
  const origin = new URL(baseUrl).origin;
  console.log(`Smoke checks against ${origin}`);
  let ok = true;
  for (const check of CHECKS) {
    let problem;
    try {
      const res = await fetch(new URL(check.path, origin), { redirect: "manual" });
      problem = await check.verdict(res, origin);
    } catch (error) {
      problem = `request failed: ${error.message}`;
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
