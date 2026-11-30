import { expect as baseExpect, test, type Page } from "@playwright/test";
import { openAs, seedFamily, signInAs } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// The app bar while a tab's data is on its way (#89, review of #94). Its links are in every page's
// static shell, so they are on screen before the session is read and before React owns the page.
// A press or a focused link there has to survive the viewer's bundle arriving, and a click before
// hydration has to stay in the client. Signed-in pages need test sign-in (next dev).
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

// Next's Instant Navigation Testing API, on in next dev, by the cookie protocol @next/playwright's
// `instant()` uses: while this cookie is set, a client navigation shows only the destination's
// prefetched shell and its dynamic data waits; deleting it lets the data in.
const HOLD_DATA = "next-instant-navigation-testing";

/**
 * Sets the cookie, then waits until the page has taken the lock (it does so on a CookieStore event,
 * and swaps `window.fetch` while it holds it): a tap before then would start a navigation the lock
 * later stalls.
 */
async function holdNavigationData(page: Page) {
  await page.evaluate(() => {
    (window as { fetchBeforeHold?: typeof fetch }).fetchBeforeHold = window.fetch;
  });
  const { hostname } = new URL(TEST_AUTH_URL);
  const value = JSON.stringify([0, `p${Math.random()}`]);
  await page.context().addCookies([{ name: HOLD_DATA, value, domain: hostname, path: "/" }]);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.fetch !== (window as { fetchBeforeHold?: typeof fetch }).fetchBeforeHold,
      ),
    )
    .toBe(true);
}
/**
 * Deletes only that cookie, by expiring it: `clearCookies({ name })` empties the whole jar for a
 * moment, session included, and the render the release starts can land in that moment.
 */
async function releaseNavigationData(page: Page) {
  const context = page.context();
  const held = (await context.cookies()).filter((cookie) => cookie.name === HOLD_DATA);
  await context.addCookies(
    held.map(({ name, value, domain, path }) => ({ name, value, domain, path, expires: 1 })),
  );
}

/** Whether React has hydrated this element (it keeps its props on the element). */
const ownedByReact = (el: Element) =>
  Object.keys(el).some((key) => key.startsWith("__reactProps$"));

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main" });
/** The visible Account link: the bundle disc on a laptop, the tab on a phone. */
const account = (page: Page) => page.getByRole("banner").getByRole("link", { name: "Account" });

/**
 * Ann on Shopping, signed in, then on Family's shell with its data held back. (Family, because it
 * has no loading.tsx: next dev sometimes commits a held navigation to a route's loading.tsx instead
 * of its page's shell, and that has no bar.)
 */
async function onFamilyShell(page: Page, testInfo: Parameters<typeof seedFamily>[0]) {
  const [ann] = await seedFamily(testInfo, "Tabs", [{ name: "Ann Tabs" }]);
  // next dev's own indicator isn't the app: while a cached tab (#97) renders cold, it widens to
  // "Rendering (cold cache)…" over a phone's bottom tabs, where these tests press.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.append(style);
    });
  });
  await openAs(page, ann, "/shopping");
  for (let attempt = 1; ; attempt++) {
    await expect(account(page)).toHaveAccessibleDescription("Signed in as Ann Tabs");
    // next dev hydrates well after load. Hold the data only once React owns the page, so the lock
    // is in place and the tap is a client navigation from the start.
    const family = mainNav(page).getByRole("link", { name: "Family" });
    await expect.poll(() => family.evaluate(ownedByReact)).toBe(true);

    await holdNavigationData(page);
    // By keyboard: on a phone, next dev's own indicator sits over the Family tab.
    await family.focus();
    await page.keyboard.press("Enter");
    // next dev now and then prefetches a page's shell with some of its static part missing (more
    // often under load; main's bar too), and a held navigation into it never commits. That's the
    // test setup failing, not the bar: let the data through and start again.
    const committed = await page.waitForURL(`${TEST_AUTH_URL}/`, { timeout: 5_000 }).then(
      () => true,
      () => false,
    );
    if (committed) break;
    if (attempt === 5) throw new Error("next dev never committed Family's shell");
    await releaseNavigationData(page);
    await expect(page).toHaveURL(`${TEST_AUTH_URL}/`);
    await page.goto("/shopping");
  }
  await expect(mainNav(page).getByRole("link", { name: "Family" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // The bar is the shell's: the viewer hasn't come yet.
  await expect(account(page)).toHaveAccessibleDescription("");
}

test("a press on My list started before the viewer arrives still opens My list", async ({
  page,
}, testInfo) => {
  await onFamilyShell(page, testInfo);
  const box = (await mainNav(page).getByRole("link", { name: "My list" }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();

  await releaseNavigationData(page);
  await expect(account(page)).toHaveAccessibleDescription("Signed in as Ann Tabs");
  await page.mouse.up();

  await expect(page).toHaveURL(`${TEST_AUTH_URL}/my-list`);
});

test("My list focused before the viewer arrives keeps focus, and Enter opens it", async ({
  page,
}, testInfo) => {
  await onFamilyShell(page, testInfo);
  const myList = mainNav(page).getByRole("link", { name: "My list" });
  await myList.focus();

  await releaseNavigationData(page);
  await expect(account(page)).toHaveAccessibleDescription("Signed in as Ann Tabs");
  await expect(myList).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(`${TEST_AUTH_URL}/my-list`);
});

test("a tap on the bar before the page hydrates stays in the client", async ({
  page,
}, testInfo) => {
  const [ann] = await seedFamily(testInfo, "Tabs", [{ name: "Ann Tabs" }]);
  // A slow phone on a slow network: 4x CPU, and every script 1.1 s late, so the server's HTML (the
  // bar's links and the viewer in it) is on screen well before React owns it.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await route.continue().catch(() => {});
  });
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documents.push(new URL(request.url()).pathname);
    }
  });

  await signInAs(page.context(), ann);
  // Not waiting for load: the first My list link on screen, as soon as there is one.
  await page.goto("/", { waitUntil: "commit" });
  // Before the stylesheet is in, both bars can be showing: the first one.
  await mainNav(page).getByRole("link", { name: "My list" }).first().click();

  await expect(page).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  expect(documents).toEqual(["/"]);
});
