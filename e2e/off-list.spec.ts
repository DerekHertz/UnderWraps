import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";
import { bundleOf, chipOf, openToEdit, wrapSignals } from "./bundles";
import { recordResponses } from "./responses";
import { personPage, seedFamily, signInAs, type Wish } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// DER-90: a gift bought off someone's list. The rest of the family sees it on that person's list;
// the person it is for never does, in any page, navigation or action response their browser gets.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const ANN_WISHES: Wish[] = [
  { title: "Hario V60 pour-over kit", url: "https://coffee.example/v60", priceCents: 34_00 },
  { title: "Merino hiking socks", url: "https://socks.example/merino", priceCents: 26_00 },
];
const GIFT = {
  title: "Copper bird feeder",
  url: "https://garden.example/copper-feeder",
  note: "Wrapped, in the hall cupboard",
};
// Anything a page or payload could use to name the section or the entry.
const HINTS = [GIFT.title, GIFT.url, GIFT.note, "garden.example", "Also bought", "not on the list"];

/** Opens `name`'s list from the family home; returns their member id. */
async function openList(page: Page, name: string) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  return page.url().slice(page.url().lastIndexOf("/") + 1);
}

/** What the signed-in page says, as text: a count or a section that changes shows here. */
async function mainText(page: Page, path: string, heading: string | RegExp) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  return page.locator("main:visible").innerText();
}

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({
    path: testInfo.outputPath(file),
    animations: "disabled",
    fullPage: true,
  });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

test("a gift off the list is seen by the family, never by its recipient", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const [annSeed, benSeed, calSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", items: ANN_WISHES },
    { name: "Ben Okafor" },
    { name: "Cal Whitfield" },
  ]);
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);
  const cal = await personPage(browser, testInfo, calSeed);

  const homeBefore = await mainText(ann, "/", / family$/);
  const listBefore = await mainText(ann, "/my-list", "My list");

  // Ben records it from Ann's list.
  const annId = await openList(ben, "Ann Whitfield");
  const section = ben.locator("[data-off-list]");
  await expect(
    section.getByRole("heading", { name: "Also bought, not on the list" }),
  ).toBeVisible();
  await section.getByRole("button", { name: "I bought something that isn’t on the list" }).click();
  const sheet = ben.getByRole("dialog", { name: "Something for Ann" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("What did you get?").fill(GIFT.title);
  await sheet.getByLabel(/^Link/).fill(GIFT.url);
  await sheet.getByLabel(/^Note/).fill(GIFT.note);
  await shoot(ben, testInfo, "off-list-form");
  await sheet.getByRole("button", { name: "Add gift" }).click();
  await expect(sheet).toBeHidden();
  const benEntry = ben.locator("[data-off-list-gift]");
  await expect(benEntry).toHaveCount(1);
  await expect(benEntry.getByRole("link", { name: GIFT.title })).toBeVisible();
  await expect(benEntry.getByText("Bought by you")).toBeVisible();
  await expect(benEntry.getByRole("button", { name: `Edit ${GIFT.title}` })).toBeVisible();

  // Cal sees it, and whose it is, but cannot edit it.
  await openList(cal, "Ann Whitfield");
  const calList = cal.getByRole("list", { name: "Also bought for Ann Whitfield" });
  await expect(calList.getByRole("listitem")).toHaveCount(1);
  await expect(calList.getByRole("link", { name: GIFT.title })).toBeVisible();
  await expect(calList.getByText(/^Ben\b.* bought it$/)).toBeVisible();
  await expect(calList.getByText(GIFT.note)).toBeVisible();
  await expect(calList.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
  await cal.locator("[data-off-list]").scrollIntoViewIfNeeded();
  await shoot(cal, testInfo, "off-list-other-member");

  // Ann: every page, navigation and action response, from here on.
  const responses = recordResponses(ann);
  expect(await mainText(ann, "/", / family$/)).toBe(homeBefore);
  expect(await mainText(ann, "/my-list", "My list")).toBe(listBefore);
  await ann.goto(`/members/${annId}`);
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await ann.goto("/");
  await ann
    .getByRole("link", { name: /My list/ })
    .first()
    .click();
  await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  expect(await ann.locator("main:visible").innerText()).toBe(listBefore);
  await expect(ann.locator("[data-off-list], [data-off-list-gift]")).toHaveCount(0);
  await shoot(ann, testInfo, "off-list-recipient");
  const source = await ann.content();
  // A server action on her list re-renders the page into its response.
  const edit = await openToEdit(ann, ANN_WISHES[1].title);
  await edit.getByLabel("Price").fill("27");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(ann.getByText("$27")).toBeVisible();

  const all = await responses();
  const kinds = new Set(all.map((r) => `${r.method} ${r.kind}`));
  expect([...kinds]).toEqual(expect.arrayContaining(["GET html", "GET rsc", "POST rsc"]));
  for (const r of [...all, { method: "DOM", kind: "html", url: ann.url(), body: source }]) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    for (const hint of HINTS) expect(r.body, where).not.toContain(hint);
    expect(r.body.match(/.{0,60}off.?list.{0,60}/gi) ?? [], where).toEqual([]);
  }

  // Still there for everyone else.
  await cal.reload();
  await expect(calList.getByRole("listitem")).toHaveCount(1);
  await ben.context().close();
  await cal.context().close();
});

/** Opens `name`'s list and claims `title` on it, as its detail sheet does. */
async function claimOn(page: Page, name: string, title: string) {
  const id = await openList(page, name);
  await bundleOf(page, title).click();
  const detail = page.getByRole("dialog");
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await detail.getByRole("button", { name: "Close", exact: true }).click();
  await expect(detail).toBeHidden();
  return id;
}

/** `page`'s shopping list, opened from the tab bar; returns the section for `name`, if any. */
async function openShopping(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("link", { name: "Shopping" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();
  return page.locator("main:visible").getByRole("region", { name: `For ${name}` });
}

/** mainText() for the shopping list, once it has loaded: its band shows before the list does. */
async function shoppingText(page: Page) {
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();
  await shoppingLoaded(page);
  return page.locator("main:visible").innerText();
}

/** Waits for the shopping list itself, or its empty state, in place of its skeleton. */
async function shoppingLoaded(page: Page) {
  const main = page.locator("main:visible");
  await expect(
    main.getByRole("region", { name: "Totals" }).or(main.getByText("Nothing to buy yet")),
  ).toBeVisible();
  await expect(main.getByText("Loading your shopping list")).toHaveCount(0);
}

test("a gift off the list, added from Shopping, stays the giver's there and hidden from its recipient", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const [annSeed, benSeed, calSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", items: ANN_WISHES },
    { name: "Ben Okafor" },
    { name: "Cal Whitfield" },
  ]);
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);
  const cal = await personPage(browser, testInfo, calSeed);

  const homeBefore = await mainText(ann, "/", / family$/);
  const listBefore = await mainText(ann, "/my-list", "My list");
  const shoppingBefore = await shoppingText(ann);

  // Ben and Cal each claim one of Ann's wishes, so she is on both their shopping lists.
  const annId = await claimOn(ben, "Ann Whitfield", ANN_WISHES[0].title);
  await claimOn(cal, "Ann Whitfield", ANN_WISHES[1].title);

  // Ben records the gift from his shopping list, under Ann.
  const forAnn = await openShopping(ben, "Ann Whitfield");
  await expect(forAnn.getByRole("link", { name: ANN_WISHES[0].title })).toBeVisible();
  await expect(forAnn.locator("[data-off-list-gift]")).toHaveCount(0);
  await forAnn.getByRole("button", { name: "I bought something that isn’t on the list" }).click();
  const sheet = ben.getByRole("dialog", { name: "Something for Ann" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("What did you get?").fill(GIFT.title);
  await sheet.getByLabel(/^Link/).fill(GIFT.url);
  await sheet.getByLabel(/^Note/).fill("In the car");
  await shoot(ben, testInfo, "shopping-off-list-form");
  // The same form and checks as on her list.
  await sheet.getByLabel("What did you get?").fill("");
  await sheet.getByRole("button", { name: "Add gift" }).click();
  await expect(sheet.getByText("Say what you got.")).toBeVisible();
  await sheet.getByLabel("What did you get?").fill(GIFT.title);
  await sheet.getByRole("button", { name: "Add gift" }).click();
  await expect(sheet).toBeHidden();
  const benEntry = forAnn.locator("[data-off-list-gift]");
  await expect(benEntry).toHaveCount(1);
  await expect(
    forAnn.getByRole("list", { name: "Not on the list, for Ann Whitfield" }).getByRole("listitem"),
  ).toHaveCount(1);
  await expect(benEntry.getByRole("link", { name: GIFT.title })).toBeVisible();
  await expect(benEntry.getByText("Not on the list")).toBeVisible();
  await expect(benEntry.getByText("In the car")).toBeVisible();
  // His claim is still there, and the totals are the claims' own.
  await expect(forAnn.getByRole("link", { name: ANN_WISHES[0].title })).toBeVisible();
  const totals = ben.locator("main:visible").getByRole("region", { name: "Totals" });
  await expect(totals.getByRole("heading", { name: "You're getting 1 gift" })).toBeVisible();
  await expect(
    totals.getByText("Plus 1 gift not on the list, with no price to count."),
  ).toBeVisible();

  // He edits it there, with the same sheet.
  await benEntry.getByRole("button", { name: `Edit ${GIFT.title}` }).click();
  const edit = ben.getByRole("dialog", { name: "Edit gift" });
  await edit.getByLabel(/^Note/).fill(GIFT.note);
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(benEntry.getByText(GIFT.note)).toBeVisible();
  await expect(benEntry.getByText("In the car")).toHaveCount(0);
  await shoot(ben, testInfo, "shopping-off-list");

  // And it's on Ann's list for him, as his.
  await openList(ben, "Ann Whitfield");
  const onList = ben.getByRole("list", { name: "Also bought for Ann Whitfield" });
  await expect(onList.getByRole("listitem")).toHaveCount(1);
  await expect(onList.getByRole("link", { name: GIFT.title })).toBeVisible();
  await expect(onList.getByText("Bought by you")).toBeVisible();
  await expect(onList.getByText(GIFT.note)).toBeVisible();

  // Cal sees it on Ann's list, as Ben's; his own shopping list has only his own gift for Ann.
  await openList(cal, "Ann Whitfield");
  const calList = cal.getByRole("list", { name: "Also bought for Ann Whitfield" });
  await expect(calList.getByRole("listitem")).toHaveCount(1);
  await expect(calList.getByText(/^Ben\b.* bought it$/)).toBeVisible();
  await expect(calList.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
  const calForAnn = await openShopping(cal, "Ann Whitfield");
  await expect(calForAnn.getByRole("link", { name: ANN_WISHES[1].title })).toBeVisible();
  await expect(cal.locator("[data-off-list-gift]")).toHaveCount(0);
  for (const hint of [GIFT.title, GIFT.note, GIFT.url]) {
    expect(await cal.locator("main:visible").innerText()).not.toContain(hint);
    expect(await cal.content()).not.toContain(hint);
  }

  // Ann: every page, navigation and action response, from here on.
  const responses = recordResponses(ann);
  expect(await mainText(ann, "/", / family$/)).toBe(homeBefore);
  expect(await mainText(ann, "/my-list", "My list")).toBe(listBefore);
  expect(await shoppingText(ann)).toBe(shoppingBefore);
  await ann.goto(`/members/${annId}`);
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  // Her own shopping list, from the tab bar.
  await openShopping(ann, "Ann Whitfield");
  await shoppingLoaded(ann);
  expect(await ann.locator("main:visible").innerText()).toBe(shoppingBefore);
  await expect(ann.locator("[data-off-list], [data-off-list-gift]")).toHaveCount(0);
  await expect(
    ann.locator("main:visible").getByRole("region", { name: "For Ann Whitfield" }),
  ).toHaveCount(0);
  await shoot(ann, testInfo, "shopping-recipient");
  const source = await ann.content();

  const all = await responses();
  const kinds = new Set(all.map((r) => `${r.method} ${r.kind}`));
  expect([...kinds]).toEqual(expect.arrayContaining(["GET html", "GET rsc"]));
  for (const r of [...all, { method: "DOM", kind: "html", url: ann.url(), body: source }]) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    for (const hint of [...HINTS, "Not on the list", "In the car"]) {
      expect(r.body, where).not.toContain(hint);
    }
    expect(r.body.match(/.{0,60}off.?list.{0,60}/gi) ?? [], where).toEqual([]);
  }

  // Ben removes it from his shopping list: gone there, and from Ann's list for Cal.
  const benForAnn = await openShopping(ben, "Ann Whitfield");
  await benForAnn.getByRole("button", { name: `Edit ${GIFT.title}` }).click();
  const removing = ben.getByRole("dialog", { name: "Edit gift" });
  await removing.getByRole("button", { name: `Remove ${GIFT.title}` }).click();
  await ben
    .getByRole("dialog", { name: `Remove ${GIFT.title}?` })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(benForAnn.locator("[data-off-list-gift]")).toHaveCount(0);
  await expect(benForAnn.getByRole("link", { name: ANN_WISHES[0].title })).toBeVisible();
  await cal.goto(`/members/${annId}`);
  await expect(cal.locator("[data-off-list]")).toBeVisible();
  await expect(cal.locator("[data-off-list-gift]")).toHaveCount(0);
  await ben.context().close();
  await cal.context().close();
});

/** Blocks the page's storage, as a strict privacy setting does: any use of it throws. */
function blockStorage() {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
}

/** `tab` goes into the background and comes back, as when its person switches to it again. */
async function leaveAndReturn(tab: Page) {
  try {
    await tab.evaluate(async () => {
      const goes = (state: DocumentVisibilityState) => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => state,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      };
      goes("hidden");
      await new Promise((resolve) => setTimeout(resolve, 50));
      goes("visible");
    });
  } catch (error) {
    // The guard may already be reloading the tab (its check on focus can answer first), which
    // ends this script with the page. What the tab shows after is asserted by the caller.
    if (!/Execution context was destroyed/.test(String(error))) throw error;
  }
}

/** `<html>`'s style: the guard covers the page with `visibility: hidden` there. */
function coverOf(tab: Page) {
  return tab
    .evaluate(() => document.documentElement.getAttribute("style") ?? "")
    .catch(() => "reloading: hidden");
}

declare global {
  interface Window {
    coverChanged?: (style: string) => void;
  }
}

/**
 * Reports every style `<html>` has from now on, however brief, to the test (exposeFunction, so
 * what was reported outlives a reload). The observer ends with the document.
 */
function watchCover() {
  const report = (style: string | null) => window.coverChanged?.(style ?? "");
  report(document.documentElement.getAttribute("style"));
  new MutationObserver((records) => {
    for (const record of records) report(record.oldValue);
    report(document.documentElement.getAttribute("style"));
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
    attributeOldValue: true,
  });
}

function ignoreReload(error: unknown) {
  if (!/Execution context was destroyed/.test(String(error))) throw error;
}

test("a tab left open for someone else never shows the gift, or a claim, to its recipient", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const [annSeed, benSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", items: ANN_WISHES },
    { name: "Ben Okafor" },
  ]);
  // One browser for both of them, with its storage blocked: no tab can tell another who it is for.
  const here = await personPage(browser, testInfo, benSeed);
  const context = here.context();
  await context.addInitScript(blockStorage);

  // Tab 1: Ben, on Ann's list, records a gift off it and claims one on it.
  const annId = await openList(here, "Ann Whitfield");
  const storage = await here.evaluate(() => {
    try {
      return typeof window.localStorage.getItem("underwraps:viewer");
    } catch {
      return "blocked";
    }
  });
  expect(storage).toBe("blocked");
  const section = here.locator("[data-off-list]");
  await section.getByRole("button", { name: "I bought something that isn’t on the list" }).click();
  const sheet = here.getByRole("dialog", { name: "Something for Ann" });
  await sheet.getByLabel("What did you get?").fill(GIFT.title);
  await sheet.getByRole("button", { name: "Add gift" }).click();
  await expect(sheet).toBeHidden();
  await bundleOf(here, ANN_WISHES[0].title).click();
  const detail = here.getByRole("dialog");
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await detail.getByRole("button", { name: "Close", exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(here.locator("[data-off-list-gift]")).toHaveCount(1);
  await expect(chipOf(here, ANN_WISHES[0].title)).toHaveText("Yours");

  // Tab 2: Ben signs out, and Ann signs in.
  const there = await context.newPage();
  await there.goto("/account");
  await there.getByRole("button", { name: "Sign out" }).click();
  await expect(there).toHaveURL(/\/sign-in/);
  await signInAs(context, annSeed);
  await there.goto("/");
  await expect(there.getByRole("heading", { level: 1, name: / family$/ })).toBeVisible();

  // Ann goes back to tab 1, and before the server says whose the session is, she presses Back:
  // the router shows Ben's family home from its cache. It stays covered until it is checked.
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await here.route("**/api/viewer", async (route) => {
    await answered;
    await route.continue();
  });
  await here.bringToFront();
  await leaveAndReturn(here);
  expect(await coverOf(here)).toContain("visibility: hidden");
  const states: string[] = [];
  await here.exposeFunction("coverChanged", (style: string) => states.push(style));
  await here.evaluate(watchCover);
  await here.evaluate(() => history.back()).catch(ignoreReload);
  await expect(here).toHaveURL(`${TEST_AUTH_URL}/`);
  // Long enough for the cached page to show, and for its refresh (src/ui/FreshOnReturn.tsx) to
  // land, which renders it for Ann and so reloads the tab; inside the check's deadline
  // (VIEWER_DEADLINE_MS), so the check's own answer, held back, can't decide it.
  await here.waitForTimeout(1_500);
  expect(states.length).toBeGreaterThan(0);
  for (const state of states) expect(state).toContain("visibility: hidden");
  answer();
  await expect.poll(() => coverOf(here)).not.toContain("hidden");
  await here.unroute("**/api/viewer");
  await expect(here).toHaveURL(`${TEST_AUTH_URL}/`);

  // Forward to Ann's list, as it was cached for Ben: it is hers now, and the gift and Ben's claim
  // are gone from it.
  await here.evaluate(() => history.forward()).catch(ignoreReload);
  await expect(here).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await expect(here.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  await expect(here.locator("[data-off-list], [data-off-list-gift]")).toHaveCount(0);
  await expect(wrapSignals(here)).toHaveCount(0);
  const source = await here.content();
  for (const hint of HINTS) expect(source).not.toContain(hint);
  expect(here.url()).not.toContain(annId);
  await context.close();
});
