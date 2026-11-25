// Usage: pnpm smoke:prod <url>
// Read-only checks that a deployed build is the production one: sign-in works, offers Google only,
// and the dev gallery and test-only routes are not served. Sends GET requests only.
import { pathToFileURL } from "node:url";

/** Each check is a GET and a verdict on its response: null when it passes, else what went wrong. */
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
    // /test/* is not a public path, so a signed-out visitor is sent to /sign-in before the page's
    // own 404 (src/proxy.ts). Either answer means the seed form is not served.
    name: "/test/seed-list is not served (404, or a redirect to /sign-in)",
    path: "/test/seed-list",
    verdict: async (res) => {
      if (res.status === 404) return null;
      const location = res.headers.get("location") ?? "";
      if (
        res.status >= 300 &&
        res.status < 400 &&
        new URL(location, res.url).pathname === "/sign-in"
      ) {
        return null;
      }
      return `status ${res.status}${location ? ` to ${location}` : ""}, expected 404 or a redirect to /sign-in`;
    },
  },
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
      problem = await check.verdict(res);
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
