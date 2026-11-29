import { request } from "@playwright/test";
import { postSeed } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// Global setup (playwright.config.ts), after the web servers are up and before any test: `next dev`
// compiles each route on its first request, and with every worker opening its first family pages
// at once those compiles stall them all (#73). So each route the specs open on the test sign-in
// server is requested once here, signed in as a seeded family, and compiled before the tests start.

const WISH = { title: "Warm-up wish", url: "https://shop.example/warm-up", priceCents: 10_00 };

export default async function warmUp() {
  const run = `warm-up-${Date.now()}`;
  const [ann, ben] = await postSeed("Warm-up", [
    {
      name: "Ann",
      email: `ann-${run}@example.test`,
      items: [WISH],
      kids: [{ name: "Kit", items: [WISH] }],
    },
    { name: "Ben", email: `ben-${run}@example.test`, items: [WISH] },
  ]);
  const kid = ann.kidIds[0];
  const paths = [
    "/",
    "/my-list",
    "/my-list/import",
    "/add",
    "/shopping",
    "/account",
    "/settings",
    "/kids",
    "/help/share",
    `/members/${ben.memberId}`,
    `/members/${kid}`,
    `/members/${kid}/edit`,
    `/members/${kid}/import`,
    `/join/${"x".repeat(43)}`,
    "/test/my-claims",
    "/test/seed-list",
  ];
  await warmUpPaths(TEST_AUTH_URL, ann.sessionToken, paths);
}

/**
 * Requests each path signed in with `sessionToken`, without following redirects. Each must answer
 * 200: a redirect (to sign-in, say, when a reused server has another database) fails setup here,
 * naming the route, instead of in every test. A failed request reports only the route and the
 * error's first line: Playwright's call log lists the request headers, session cookie included.
 */
export async function warmUpPaths(baseURL: string, sessionToken: string, paths: string[]) {
  const api = await request.newContext({
    baseURL,
    extraHTTPHeaders: { cookie: `authjs.session-token=${sessionToken}` },
  });
  try {
    await Promise.all(
      paths.map(async (path) => {
        let response;
        try {
          response = await api.get(path, { maxRedirects: 0, timeout: 120_000 });
        } catch (error) {
          throw new Error(`warm-up ${path}: ${failure(error, sessionToken)}`);
        }
        if (response.status() === 200) return;
        const location = response.headers()["location"];
        throw new Error(
          `warm-up ${path}: expected 200, got ${response.status()}` +
            (location ? ` to ${location}` : "") +
            (location?.includes("/sign-in") ? " (a reused server with another database?)" : ""),
        );
      }),
    );
  } finally {
    await api.dispose();
  }
}

/** The error's first line, without the call log after it or the session token anywhere in it. */
function failure(error: unknown, sessionToken: string) {
  const message = error instanceof Error ? error.message : String(error);
  const firstLine = message.split("\n")[0].split("Call log:")[0].trim();
  return firstLine.replaceAll(sessionToken, "[session token]") || "request failed";
}
