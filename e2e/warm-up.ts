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
  const api = await request.newContext({
    baseURL: TEST_AUTH_URL,
    extraHTTPHeaders: { cookie: `authjs.session-token=${ann.sessionToken}` },
  });
  try {
    await Promise.all(
      paths.map(async (path) => {
        const response = await api.get(path, { maxRedirects: 0, timeout: 120_000 });
        if (response.status() >= 500) throw new Error(`warm-up ${path}: ${response.status()}`);
      }),
    );
  } finally {
    await api.dispose();
  }
}
