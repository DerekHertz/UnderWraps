import { expect as baseExpect, test, type Page } from "@playwright/test";
import { bundleOf, chipOf, wishItem, wrapSignals } from "./bundles";
import { PROD_FAMILY, prodFamily, prodPerson, signInOnProd } from "./prod-sessions";
import { recordResponses } from "./responses";
import { PROD_SESSIONS_URL } from "./servers";

// The tabs, fetched once and then switched from the viewer's own browser cache (#97), on the
// production build: only it prefetches. A tapped tab shows what it last showed at once, with no
// skeleton, and the tap's own request brings what changed. The viewer's own writes show at once;
// someone else's arrive with that request. Nothing is cached anywhere shared, an owner never gets
// a claim, and a session change in another tab drops the cache. Signed in through sessions
// seeded into the server's database (e2e/prod-seed.ts).
test.use({ baseURL: PROD_SESSIONS_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const FAMILY_H1 = `The ${PROD_FAMILY} family`;
const TABS = {
  Family: { path: "/", h1: FAMILY_H1 },
  "My list": { path: "/my-list", h1: "My list" },
  Shopping: { path: "/shopping", h1: "My shopping list" },
  Account: { path: "/account", h1: "Your account" },
} as const;
type Tab = keyof typeof TABS;

/** The tab's link in the bar this device shows (the desktop's Account is the bundle disc). */
function tabLink(page: Page, tab: Tab) {
  return page
    .getByRole("banner")
    .getByRole("link", { name: tab, exact: true })
    .filter({ visible: true });
}

/** Whether a request is a tap's (or Back's) own request to the server, not a prefetch. */
function isNavigationRequest(headers: Record<string, string>, method: string) {
  return (
    method === "GET" && headers["rsc"] === "1" && headers["next-router-prefetch"] === undefined
  );
}

/**
 * Holds every navigation request until `release()`, so what a tap shows before the server answers
 * is what the browser had. Prefetches and server actions go through.
 */
async function holdNavigations(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const held: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (isNavigationRequest(request.headers(), request.method())) {
      held.push(new URL(request.url()).pathname);
      await gate;
    }
    await route.fallback();
  });
  return { held, release };
}

/**
 * Waits for the tab's prefetch with the viewer's data in it (its runtime App Shell), one sent at
 * `since` (ms since the epoch) or later.
 */
function tabPrefetched(page: Page, tab: Tab, since = 0) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === TABS[tab].path &&
      response.request().headers()["next-router-prefetch"] === "3" &&
      response.request().timing().startTime >= since &&
      response.ok(),
  );
}

/** Ann's row on Family, saying how many of her wishes are still open. */
function annsRow(page: Page, open: number) {
  return page.getByRole("link", { name: `Ann Lindqvist 3 wishes · ${open} still open` });
}

const LOADING = '[data-loading], [aria-busy="true"]';

type Frame = { t: number; path: string; h1s: string[]; loading: string[]; seen: string[] };

/**
 * Records, on every animation frame where it changed, what the page shows: its path, its visible
 * h1s, its visible loading states, and which of `watch` its visible text has.
 */
async function recordFrames(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __frames: unknown[]; __watch: string[] };
    w.__frames = [];
    w.__watch = [];
    let last = "";
    const tick = () => {
      const visible = (selector: string) =>
        [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility());
      const text = document.body?.innerText ?? "";
      const frame = {
        path: location.pathname,
        h1s: visible("h1").map((el) => (el.textContent ?? "").trim()),
        loading: visible('[data-loading], [aria-busy="true"]').map(
          (el) => el.getAttribute("aria-label") ?? "busy",
        ),
        seen: w.__watch.filter((s) => text.includes(s)),
      };
      const key = JSON.stringify(frame);
      if (key !== last) w.__frames.push({ t: performance.now(), ...frame });
      last = key;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return {
    watch: (strings: string[]) =>
      page.evaluate((s) => {
        (window as unknown as { __watch: string[] }).__watch = s;
      }, strings),
    mark: () => page.evaluate(() => (window as unknown as { __frames: unknown[] }).__frames.length),
    since: (mark: number) =>
      page.evaluate(
        (n) => (window as unknown as { __frames: Frame[] }).__frames.slice(n),
        mark,
      ) as Promise<Frame[]>,
  };
}

/** On Ann's list, open: claims `title` and closes the gift again. Returns when it was sent. */
async function claimHere(page: Page, title: string) {
  await bundleOf(page, title).click();
  const detail = page.getByRole("dialog");
  const sent = Date.now();
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
  return sent;
}

/** `page` opens Ann's list and claims `title` there. */
async function claimOnAnnsList(page: Page, annId: string, title: string) {
  await page.goto(`/members/${annId}`);
  return claimHere(page, title);
}

test("a tab shows at once from the cache, then someone else's claim from the tap's request", async ({
  browser,
}, testInfo) => {
  const { ann, ben, cal, wishes } = prodFamily(testInfo, "others");
  const page = await prodPerson(browser, testInfo, cal);
  const frames = await recordFrames(page);
  const familyReady = tabPrefetched(page, "Family");
  await page.goto("/my-list");
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  await familyReady;

  const ben1 = await prodPerson(browser, testInfo, ben);
  await claimOnAnnsList(ben1, ann.memberId, wishes[0]);

  const { held, release } = await holdNavigations(page);
  await frames.watch(["3 wishes · 3 still open", "3 wishes · 2 still open"]);
  const mark = await frames.mark();
  await tabLink(page, "Family").click();
  // Before the server answers: Family as the cache had it, Ben's claim not yet in.
  await expect(page.getByRole("heading", { level: 1, name: FAMILY_H1 })).toBeVisible();
  await expect(annsRow(page, 3)).toBeVisible();
  expect(held).toEqual(["/"]);
  release();
  // The tap's own request brings it.
  await expect(annsRow(page, 2)).toBeVisible({ timeout: 2_000 });

  const shown = await frames.since(mark);
  expect(shown.filter((f) => f.loading.length > 0)).toEqual([]);
  expect(shown.filter((f) => f.path === "/" && f.h1s.length === 0)).toEqual([]);
  await ben1.context().close();
  await page.context().close();
});

test("your own claim is on Shopping the moment you open it", async ({ browser }, testInfo) => {
  const { ann, ben, wishes } = prodFamily(testInfo, "own");
  const page = await prodPerson(browser, testInfo, ben);
  const frames = await recordFrames(page);
  const shoppingReady = tabPrefetched(page, "Shopping");
  await page.goto(`/members/${ann.memberId}`);
  await shoppingReady;
  await frames.watch([wishes[0], "Nothing to buy yet"]);

  // Opened straight after the claim: whatever shows first, never the list from before it.
  await claimHere(page, wishes[0]);
  let mark = await frames.mark();
  await tabLink(page, "Shopping").click();
  await expect(page.getByRole("link", { name: wishes[0] })).toBeVisible();
  let shown = await frames.since(mark);
  expect(shown.filter((f) => f.seen.includes("Nothing to buy yet"))).toEqual([]);

  // Once the tabs are fetched again after a claim: from the cache, before the server answers.
  await page.goBack();
  await expect(wishItem(page, wishes[1])).toBeVisible();
  const sent = await claimHere(page, wishes[1]);
  await tabPrefetched(page, "Shopping", sent);
  const { held, release } = await holdNavigations(page);
  mark = await frames.mark();
  await tabLink(page, "Shopping").click();
  await expect(page.getByRole("link", { name: wishes[1] })).toBeVisible();
  shown = await frames.since(mark);
  expect(shown.filter((f) => f.loading.length > 0)).toEqual([]);
  expect(held).toEqual(["/shopping"]);
  release();
  await page.context().close();
});

test("an owner's cached and prefetched tabs never carry a claim", async ({ browser }, testInfo) => {
  const { ann, ben, wishes } = prodFamily(testInfo, "owner");
  const page = await prodPerson(browser, testInfo, ann);
  const responses = recordResponses(page);
  // Waited for from before the page loads: the prefetch can be in before the heading shows.
  const myListReady = tabPrefetched(page, "My list");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: FAMILY_H1 })).toBeVisible();
  await myListReady;

  const ben1 = await prodPerson(browser, testInfo, ben);
  await claimOnAnnsList(ben1, ann.memberId, wishes[0]);
  for (const tab of ["My list", "Shopping", "Account", "Family", "My list"] as const) {
    await tabLink(page, tab).click();
    await expect(page.getByRole("heading", { level: 1, name: TABS[tab].h1 })).toBeVisible();
  }
  await page.waitForLoadState("networkidle");
  await expect(wishItem(page, wishes[0])).toBeVisible();
  await expect(wrapSignals(page)).toHaveCount(0);

  const all = await responses();
  const prefetches = all.filter((r) => new URL(r.url).pathname === "/my-list" && r.kind === "rsc");
  expect(prefetches.length).toBeGreaterThan(1);
  for (const r of all) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    expect(r.body.match(/.{0,80}claim.{0,80}/gi) ?? [], where).toEqual([]);
    if (new URL(r.url).pathname === "/my-list") expect(r.body, where).not.toContain("Ben Okafor");
  }
  await ben1.context().close();
  await page.context().close();
});

test("the tabs' private data is never cacheable by a server or CDN", async ({
  browser,
}, testInfo) => {
  const { cal } = prodFamily(testInfo, "others");
  const page = await prodPerson(browser, testInfo, cal);
  const headers: Record<string, string>[] = [];
  page.on("response", (response) => {
    if (response.request().headers()["next-router-prefetch"] === "3")
      headers.push(response.headers());
  });
  const ready = Promise.all(
    (["My list", "Shopping", "Account"] as const).map((t) => tabPrefetched(page, t)),
  );
  await page.goto("/");
  await ready;
  expect(headers.length).toBeGreaterThanOrEqual(3);
  for (const h of headers) expect(h["cache-control"]).toMatch(/\bprivate\b.*\bno-store\b/);
  await page.context().close();
});

test("signing out, or someone else signing in, in another tab drops this tab's cache", async ({
  browser,
}, testInfo) => {
  const { ann, ben } = prodFamily(testInfo, "session");
  const here = await prodPerson(browser, testInfo, ann);
  await here.goto("/shopping");
  await expect(here.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();

  // Someone else signs in, in another tab of the same browser.
  const context = here.context();
  await signInOnProd(context, ben);
  const reloaded = here.waitForEvent("load");
  const there = await context.newPage();
  await there.goto("/");
  await expect(there.getByRole("heading", { level: 1, name: FAMILY_H1 })).toBeVisible();
  await reloaded;
  await tabLink(here, "Account").click();
  await expect(here.getByText("Ben Okafor, in the Lindqvist family")).toBeVisible();

  // Then signs out there: this tab reloads, to sign-in.
  const reloadedAgain = here.waitForEvent("load");
  await there.goto("/account");
  await there.getByRole("button", { name: "Sign out" }).click();
  await expect(there).toHaveURL(/\/sign-in/);
  await reloadedAgain;
  await expect(here).toHaveURL(/\/sign-in/);
  await context.close();
});

/** The viewer key this tab's pages last recorded for the browser (src/ui/shell/SessionKey.tsx). */
function recordedViewer(page: Page) {
  return page.evaluate(() => window.localStorage.getItem("underwraps:viewer"));
}

test("someone else signing in through an invite, in another tab, drops this tab's cache", async ({
  browser,
}, testInfo) => {
  const { ann, ben } = prodFamily(testInfo, "invite");
  const here = await prodPerson(browser, testInfo, ann);
  await here.goto("/shopping");
  await expect(here.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();
  await expect.poll(() => recordedViewer(here)).toMatch(/^[\w-]{22}$/);
  const annsKey = await recordedViewer(here);

  // Ben signs in, in another tab of the same browser, and the sign-in comes back to an invite: a
  // page without the signed-in header.
  const context = here.context();
  await signInOnProd(context, ben);
  const reloaded = here.waitForEvent("load");
  const there = await context.newPage();
  await there.goto("/join/review-invitation");
  await expect(
    there.getByRole("heading", { level: 1, name: "This invite link isn't valid anymore" }),
  ).toBeVisible();
  // The invite records Ben, and this tab reloads as him.
  await expect.poll(() => recordedViewer(there)).toMatch(/^[\w-]{22}$/);
  expect(await recordedViewer(there)).not.toBe(annsKey);
  await reloaded;
  await tabLink(here, "Account").click();
  await expect(here.getByText("Ben Okafor, in the Lindqvist family")).toBeVisible();
  await context.close();
});

test("Back and Forward still ask the server: a claim made meanwhile shows", async ({
  browser,
}, testInfo) => {
  const { ann, ben, cal, wishes } = prodFamily(testInfo, "back");
  const page = await prodPerson(browser, testInfo, cal);
  await page.goto("/");
  await page.getByRole("link", { name: /^Ann Lindqvist/ }).click();
  await expect(wishItem(page, wishes[0])).toBeVisible();
  await tabLink(page, "Shopping").click();
  await expect(page.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();

  const ben1 = await prodPerson(browser, testInfo, ben);
  await claimOnAnnsList(ben1, ann.memberId, wishes[0]);
  await page.goBack();
  await expect(chipOf(page, wishes[0])).toHaveText("Ben has it");

  await page.goBack();
  await expect(annsRow(page, 2)).toBeVisible();
  await claimOnAnnsList(ben1, ann.memberId, wishes[1]);
  await page.goForward();
  await expect(chipOf(page, wishes[1])).toHaveText("Ben has it");
  await ben1.context().close();
  await page.context().close();
});

/**
 * Derek's recording after #94: a tab switch flashed other pages visited before. Through every
 * switch, each frame may show only the page tapped from, the target's loading state, or the
 * target: never another page's heading. Cold (straight after the first load, before anything is
 * prefetched) and warm (everything cached), with the server slowed so the wait shows.
 */
for (const warm of [false, true]) {
  test(`a tab switch never shows another page (${warm ? "warm" : "cold"})`, async ({
    browser,
  }, testInfo) => {
    const { ann } = prodFamily(testInfo, "flash");
    const page = await prodPerson(browser, testInfo, ann);
    const frames = await recordFrames(page);
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (isNavigationRequest(request.headers(), request.method())) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      await route.fallback();
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: FAMILY_H1 })).toBeVisible();
    // Warm: whatever the links prefetch is in, so this holds with or without the tabs' cache.
    if (warm) await page.waitForLoadState("networkidle");

    const sequence: Tab[] = ["My list", "Shopping", "Family", "Account"];
    let from: Tab = "Family";
    for (const to of [...sequence, ...sequence]) {
      const mark = await frames.mark();
      // The tap's own request, held back 400 ms above: the target can show before it is answered.
      const answered = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === TABS[to].path &&
          isNavigationRequest(response.request().headers(), response.request().method()),
      );
      await tabLink(page, to).click();
      await expect(page.getByRole("heading", { level: 1, name: TABS[to].h1 })).toBeVisible();
      await expect(page.locator(LOADING).filter({ visible: true })).toHaveCount(0);
      // Sampled until the answer is in and painted, so a flash it brings late is caught too.
      await (await answered).finished();
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const allowed = new Set<string>([TABS[from].h1, TABS[to].h1]);
      const others = (await frames.since(mark)).filter((f) => f.h1s.some((h) => !allowed.has(h)));
      expect(others, `${from} → ${to}`).toEqual([]);
      from = to;
    }
    await page.context().close();
  });
}
