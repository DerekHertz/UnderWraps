import {
  request,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { TEST_AUTH_URL } from "./servers";

// Test-only setup (#73): a family with signed-in adults, their wishes and their kids, made in one
// request to /test/seed-family (test sign-in server only) instead of through the sign-in, Create
// family and Join screens. Specs about signing in or joining keep using those screens.

export type Wish = {
  title: string;
  url: string;
  priceCents?: number | null;
  note?: string | null;
  imageUrl?: string | null;
  priority?: boolean;
};
export type Kid = { name: string; items?: Wish[] };
export type Adult = { name: string; email?: string; items?: Wish[]; kids?: Kid[] };
export type SeededAdult = { memberId: string; kidIds: string[]; sessionToken: string };

export function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The address a seeded adult signs in with unless one is given: `ann-<run>@example.test`. */
export function seedEmail(name: string, run: string) {
  return `${name.split(" ")[0].toLowerCase()}-${run}@example.test`;
}

/** Creates `family` with `adults` (the first creates it, the rest join, in order). */
export function seedFamily(testInfo: TestInfo, family: string, adults: Adult[]) {
  const run = runId(testInfo);
  return postSeed(
    family,
    adults.map((a) => ({ ...a, email: a.email ?? seedEmail(a.name, run) })),
  );
}

/** seedFamily, with every address given: for setup outside a test (e2e/warm-up.ts). */
export async function postSeed(
  family: string,
  adults: (Adult & { email: string })[],
): Promise<SeededAdult[]> {
  // The proxy sends any /test/* request without a session cookie to sign-in, and checks only that
  // the cookie is there. This one names no session: the route doesn't read it.
  const api = await request.newContext({
    baseURL: TEST_AUTH_URL,
    extraHTTPHeaders: { cookie: "authjs.session-token=seed-family" },
  });
  try {
    const response = await api.post("/test/seed-family", {
      data: { family, adults },
      maxRedirects: 0,
    });
    if (!response.ok()) {
      throw new Error(`seed-family: ${response.status()} ${await response.text()}`);
    }
    const body = (await response.json()) as { adults: SeededAdult[] };
    return body.adults;
  } finally {
    await api.dispose();
  }
}

/** Signs `context` in as `adult`: their session cookie, as the test sign-in would set it. */
export async function signInAs(context: BrowserContext, adult: SeededAdult) {
  await context.addCookies([
    {
      name: "authjs.session-token",
      value: adult.sessionToken,
      url: TEST_AUTH_URL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

/** Another person on this project's device size, in their own context, signed in as `adult`. */
export async function personPage(browser: Browser, testInfo: TestInfo, adult: SeededAdult) {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: TEST_AUTH_URL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  await signInAs(context, adult);
  return context.newPage();
}

/** Signs `page` in as `adult` and opens `path` (the family home by default). */
export async function openAs(page: Page, adult: SeededAdult, path = "/") {
  await signInAs(page.context(), adult);
  await page.goto(path);
}
