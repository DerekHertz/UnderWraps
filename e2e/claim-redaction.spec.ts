import {
  expect as baseExpect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { bundleOf, chipOf, openToEdit, wishItem, wrapSignals } from "./bundles";
import { expectNotFoundPage } from "./not-found";
import { recordResponses } from "./responses";
import { clothFor } from "../src/ui/cloth/cloth";
import { personPage, seedFamily, signInAs, type Wish } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// Claims and their redaction (#9), as fake users of one family (test sign-in, next dev). The owner
// test records every document, RSC and server action response the owner's browser receives and
// looks for the claim in each one.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const ANN_WISHES: Wish[] = [
  { title: "Hario V60 pour-over kit", url: "https://coffee.example/v60", priceCents: 34_00 },
  { title: "Merino hiking socks", url: "https://socks.example/merino", priceCents: 26_00 },
  { title: "Songbirds jigsaw puzzle", url: "https://puzzles.example/songbirds" },
];
const MAYA_WISHES: Wish[] = [
  { title: "LEGO treehouse", url: "https://toys.example/treehouse", priceCents: 89_00 },
  { title: "Watercolor paint set", url: "https://art.example/paints", priceCents: 22_00 },
  { title: "Glow-in-the-dark kite", url: "https://toys.example/kite", priceCents: 18_00 },
];

/**
 * The Whitfields: Ann, with her wishes and Maya (a kid she manages, with hers), then Ben and Cal,
 * seeded straight into one family (e2e/seed.ts). Joining itself is e2e/family.spec.ts's.
 */
async function whitfields(ann: Page, browser: Browser, testInfo: TestInfo) {
  const [annSeed, benSeed, calSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", items: ANN_WISHES, kids: [{ name: "Maya", items: MAYA_WISHES }] },
    { name: "Ben Okafor" },
    { name: "Cal Whitfield" },
  ]);
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);
  const cal = await personPage(browser, testInfo, calSeed);
  return { ben, cal };
}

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

/** Unties `title` and returns the opened wish. */
async function openGift(page: Page, title: string) {
  await bundleOf(page, title).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading", { name: title })).toBeVisible();
  return detail;
}

async function closeGift(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

/** `page` claims `title` on the list it has open, from the gift's detail. */
async function claim(page: Page, title: string) {
  const detail = await openGift(page, title);
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await closeGift(page);
}

/** The opened wish's group block: everyone in the group gift, each beside their bundle. */
function groupPeople(detail: Locator) {
  return detail.getByRole("list", { name: /^Group gift/ }).getByRole("listitem");
}

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ path: testInfo.outputPath(file), animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

/** Bought state and group gifts (#52), in any wording a page or payload might use. */
const GROUP_OR_BOUGHT = /.{0,80}(bought|chip.?in|group gift|contribut|in on it|organiz).{0,80}/gi;

test("owner payload has no claim data", async ({ page: ann, browser }, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  const annId = await openList(ben, "Ann Whitfield");
  await claim(ben, ANN_WISHES[0].title);
  // #52: Ben marks it bought and opens it to chip-in, and Cal chips in. All of it is claim data.
  const benDetail = await openGift(ben, ANN_WISHES[0].title);
  await benDetail.getByRole("button", { name: "Mark bought" }).click();
  await expect(benDetail.getByText("Bought by you")).toBeVisible();
  await benDetail.getByRole("button", { name: "Open to chip-in" }).click();
  await expect(benDetail.getByRole("button", { name: "Close chip-in" })).toBeVisible();
  await closeGift(ben);
  await openList(cal, "Ann Whitfield");
  const calDetail = await openGift(cal, ANN_WISHES[0].title);
  await calDetail.getByRole("button", { name: "Chip in" }).click();
  await expect(calDetail.getByRole("button", { name: "Leave group gift" })).toBeVisible();
  await closeGift(cal);
  await ben.goto("/test/my-claims");
  const claimIdItems = ben.getByRole("list", { name: "My claim ids" }).getByRole("listitem");
  await expect(claimIdItems).toHaveCount(1);
  const [claimId] = await claimIdItems.allTextContents();

  const responses = recordResponses(ann);
  // A full load of My list, and of Ann's own member page (which redirects there).
  await ann.goto("/my-list");
  await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  await ann.goto(`/members/${annId}`);
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  // Client navigations (RSC fetches) to My list: from the home card and from the header.
  await ann.goto("/");
  await ann
    .getByRole("link", { name: /My list/ })
    .first()
    .click();
  await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  // A server action on My list: the edit re-renders the page into the action's response.
  const sheet = await openToEdit(ann, ANN_WISHES[1].title);
  await sheet.getByLabel("Price").fill("27");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toBeHidden();
  await expect(ann.getByText("$27")).toBeVisible();
  await expect(ann.locator("[data-wish]")).toHaveCount(ANN_WISHES.length);
  await expect(wrapSignals(ann)).toHaveCount(0);
  await shoot(ann, testInfo, "owner-view");

  // Ann's own list, however it was reached. (The family home also came down, and rightly names
  // Ben as a family member; it carries no claim either, which the loop below checks too.)
  const ownList = new Set(["/my-list", `/members/${annId}`]);
  const all = await responses();
  const captured = all.filter((r) => ownList.has(new URL(r.url).pathname));
  const kinds = new Set(captured.map((r) => `${r.method} ${r.kind}`));
  // Every channel was exercised: full page loads, RSC navigations and an action response.
  expect([...kinds]).toEqual(expect.arrayContaining(["GET html", "GET rsc", "POST rsc"]));
  const withItems = captured.filter((r) => r.body.includes(ANN_WISHES[0].title));
  expect(withItems.map((r) => `${r.method} ${r.kind}`)).toEqual(
    expect.arrayContaining(["GET html", "GET rsc", "POST rsc"]),
  );
  for (const r of captured) {
    // Neither the organizer nor the contributor (the family home rightly names both as members).
    expect(r.body, `${r.method} ${r.kind} ${r.url}`).not.toContain("Ben Okafor");
    expect(r.body, `${r.method} ${r.kind} ${r.url}`).not.toContain("Cal Whitfield");
  }
  for (const r of all) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    expect(r.body, where).not.toContain(claimId);
    expect(r.body.match(/.{0,80}claim.{0,80}/gi) ?? [], where).toEqual([]);
    expect(r.body.match(GROUP_OR_BOUGHT) ?? [], where).toEqual([]);
  }

  // The claim is still there for everyone else.
  await cal.reload();
  // Ben's bought group gift, with Cal in it: fully wrapped, in Ben's cloth, with a chip that says so.
  await expect(wishItem(cal, ANN_WISHES[0].title)).toHaveAttribute("data-form", "bought");
  await expect(chipOf(cal, ANN_WISHES[0].title)).toHaveText("You + 1 · bought");
  await ben.context().close();
  await cal.context().close();
});

test("claimer sees Claimed by you; third member sees Claimed", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  const v60 = ANN_WISHES[0].title;

  await openList(ben, "Ann Whitfield");
  const detail = await openGift(ben, v60);
  await expect(detail.getByText("Ann Whitfield will never see who picked it.")).toBeVisible();
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await expect(detail.getByRole("button", { name: "Unclaim" })).toBeVisible();
  await shoot(ben, testInfo, "claimed-by-me-detail");
  await closeGift(ben);
  await expect(chipOf(ben, v60)).toHaveText("Yours");
  await expect(wishItem(ben, v60)).toHaveAttribute("data-form", "claimed");
  await expect(chipOf(ben, ANN_WISHES[1].title)).toHaveCount(0);
  await shoot(ben, testInfo, "claimed-by-me");

  // Cal sees who has it, and can't take it. Nothing of Ben's own view reaches Cal.
  await openList(cal, "Ann Whitfield");
  await expect(chipOf(cal, v60)).toHaveText("Ben has it");
  await expect(cal.getByText("Claimed by you")).toHaveCount(0);
  await expect(cal.getByText("Yours", { exact: true })).toHaveCount(0);
  const calDetail = await openGift(cal, v60);
  await expect(calDetail.getByText("Ben Okafor is getting this")).toBeVisible();
  await expect(calDetail.getByRole("button", { name: "I'll get this" })).toBeDisabled();
  await shoot(cal, testInfo, "claimed-by-other-detail");
  await closeGift(cal);
  await shoot(cal, testInfo, "claimed-by-other");

  // A second tab of Ben's, left open on the list while he still has the claim.
  const staleTab = await ben.context().newPage();
  await openList(staleTab, "Ann Whitfield");
  await expect(chipOf(staleTab, v60)).toHaveText("Yours");

  // Ben changes his mind: the wish is open again for Cal.
  const again = await openGift(ben, v60);
  await again.getByRole("button", { name: "Unclaim" }).click();
  await expect(again.getByRole("button", { name: "I'll get this" })).toBeEnabled();
  await closeGift(ben);
  await expect(chipOf(ben, v60)).toHaveCount(0);
  await expect(wishItem(ben, v60)).toHaveAttribute("data-form", "open");
  await cal.reload();
  await expect(chipOf(cal, v60)).toHaveCount(0);

  // The stale tab still offers Unclaim. Its claim is gone, so pressing it is a 404 that changes
  // nothing; reloading catches the tab up.
  const stale = await openGift(staleTab, v60);
  await expect(stale.getByText("Claimed by you")).toBeVisible();
  const posted = staleTab.waitForResponse(
    (r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined,
  );
  await stale.getByRole("button", { name: "Unclaim" }).click();
  expect((await posted).status()).toBe(404);
  await expectNotFoundPage(staleTab);
  await shoot(staleTab, testInfo, "stale-unclaim-detail");
  await staleTab.reload();
  await expect(chipOf(staleTab, v60)).toHaveCount(0);
  await cal.reload();
  await expect(chipOf(cal, v60)).toHaveCount(0);
  await ben.context().close();
  await cal.context().close();
});

// #76 review: the opened wish's modal <dialog> lives in its bundle's list item, and the filter hides
// items. A claim (or unclaim) that moves the wish out of the filter must not hide the dialog while
// it is still modal, which would leave the whole page inert behind nothing.
test("a claim that moves a wish out of the filter leaves nothing inert", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  const [v60, socks] = [ANN_WISHES[0].title, ANN_WISHES[1].title];
  const show = ben.getByRole("group", { name: "Show" });
  const openFilter = show.getByRole("button", { name: /^Open \d/ });
  const wrapsFilter = show.getByRole("button", { name: /^Under wraps \d/ });
  const modal = ben.locator(":modal");

  await openList(ben, "Ann Whitfield");
  await openFilter.click();
  const detail = await openGift(ben, v60);
  await detail.getByRole("button", { name: "I'll get this" }).click();
  // The sheet stays to say what happened, though the wish no longer matches Open.
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await expect(ben.locator("dialog:modal")).toBeVisible();
  await expect(ben.locator("dialog:modal").getByRole("button", { name: "Unclaim" })).toBeVisible();
  await closeGift(ben);
  await expect(modal).toHaveCount(0);
  await expect(wishItem(ben, v60)).toBeHidden();
  // Focus can't go back to a hidden bundle: it lands on the filter, visible.
  await expect(openFilter).toBeFocused();
  await expect(openFilter).toBeVisible();
  // And the page answers: another wish opens and closes back to its bundle.
  await openGift(ben, socks);
  await closeGift(ben);
  await expect(bundleOf(ben, socks)).toBeFocused();

  // Under wraps: unclaiming moves it out the other way. Esc this time.
  await wrapsFilter.click();
  const again = await openGift(ben, v60);
  await again.getByRole("button", { name: "Unclaim" }).click();
  await expect(again.getByRole("button", { name: "I'll get this" })).toBeEnabled();
  await expect(ben.locator("dialog:modal")).toBeVisible();
  await ben.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(wishItem(ben, v60)).toBeHidden();
  await expect(wrapsFilter).toBeFocused();
  await expect(wrapsFilter).toBeVisible();
  await ben.context().close();
  await cal.context().close();
});

/**
 * Holds the response to the next server action `page` posts to the page it's on: the server
 * finishes it, but the page gets the answer only after `release()`. `held` settles once it's held.
 */
async function holdNextAction(page: Page) {
  const path = new URL(page.url()).pathname;
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let markHeld!: () => void;
  const held = new Promise<void>((resolve) => (markHeld = resolve));
  let taken = false;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const request = route.request();
      if (taken || request.method() !== "POST" || !(await request.headerValue("next-action"))) {
        return route.fallback();
      }
      taken = true;
      const response = await route.fetch();
      markHeld();
      await released;
      await route.fulfill({ response });
    },
  );
  return { held, release };
}

test("a claim answered after its sheet closed hands focus to the filter", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  const [v60, socks] = [ANN_WISHES[0].title, ANN_WISHES[1].title];
  const show = ben.getByRole("group", { name: "Show" });
  const openFilter = show.getByRole("button", { name: /^Open \d/ });
  const wrapsFilter = show.getByRole("button", { name: /^Under wraps \d/ });

  // Open: claim, then Close before the answer. Focus goes back to the bundle, still shown.
  await openList(ben, "Ann Whitfield");
  await openFilter.click();
  let detail = await openGift(ben, v60);
  let answer = await holdNextAction(ben);
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await answer.held;
  await closeGift(ben);
  await expect(bundleOf(ben, v60)).toBeFocused();
  // The answer hides the wish under focus: focus moves to the filter, not the page.
  answer.release();
  await expect(openFilter).toHaveText(/^Open 2/);
  await expect(wishItem(ben, v60)).toBeHidden();
  await expect(openFilter).toBeFocused();

  // Under wraps: unclaim, then Esc before the answer.
  await wrapsFilter.click();
  detail = await openGift(ben, v60);
  answer = await holdNextAction(ben);
  await detail.getByRole("button", { name: "Unclaim" }).click();
  await answer.held;
  await ben.keyboard.press("Escape");
  await expect(ben.getByRole("dialog")).toBeHidden();
  await expect(bundleOf(ben, v60)).toBeFocused();
  answer.release();
  await expect(wrapsFilter).toHaveText(/^Under wraps 0/);
  await expect(wishItem(ben, v60)).toBeHidden();
  await expect(wrapsFilter).toBeFocused();

  // Focus the user moved on stays where they put it.
  await openFilter.click();
  detail = await openGift(ben, v60);
  answer = await holdNextAction(ben);
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await answer.held;
  await closeGift(ben);
  await bundleOf(ben, socks).focus();
  answer.release();
  await expect(openFilter).toHaveText(/^Open 2/);
  await expect(wishItem(ben, v60)).toBeHidden();
  await expect(bundleOf(ben, socks)).toBeFocused();
  await ben.context().close();
  await cal.context().close();
});

test("manager sees claim on kid list", async ({ page: ann, browser }, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);

  await openList(ben, "Maya");
  await claim(ben, MAYA_WISHES[0].title);

  // Ann manages Maya: she sees Ben's claim, and may claim for her own kid.
  await openList(ann, "Maya");
  await expect(ann.getByText("Managed by you ·")).toBeVisible();
  await expect(chipOf(ann, MAYA_WISHES[0].title)).toHaveText("Ben has it");
  await claim(ann, MAYA_WISHES[1].title);
  await expect(chipOf(ann, MAYA_WISHES[1].title)).toHaveText("Yours");
  await expect(chipOf(ann, MAYA_WISHES[2].title)).toHaveCount(0);
  await shoot(ann, testInfo, "manager-view");

  await openList(cal, "Maya");
  await expect(chipOf(cal, MAYA_WISHES[1].title)).toHaveText("Ann has it");
  await ben.context().close();
  await cal.context().close();
});

test("group block: three chipping in, each with their bundle and name", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  // A long name, to wrap inside the block on a 375px phone. Ann manages Maya and chips in as a giver.
  const max = "Maximilian Alexander Featherstonehaugh-Ellsworth-Cholmondeley";
  const [annSeed, benSeed, maxSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", kids: [{ name: "Maya", items: MAYA_WISHES }] },
    { name: "Ben Okafor" },
    { name: max },
  ]);
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);
  const maxPage = await personPage(browser, testInfo, maxSeed);
  const lego = MAYA_WISHES[0].title;

  // Ben organizes; Ann and Max chip in from the opened wish.
  await openList(ben, "Maya");
  await claim(ben, lego);
  const organizer = await openGift(ben, lego);
  await organizer.getByRole("button", { name: "Open to chip-in" }).click();
  await expect(groupPeople(organizer)).toHaveText(["You"]);
  await closeGift(ben);
  for (const joiner of [ann, maxPage]) {
    await openList(joiner, "Maya");
    const detail = await openGift(joiner, lego);
    await detail.getByRole("button", { name: "Chip in" }).click();
    await expect(detail.getByRole("button", { name: "Leave group gift" })).toBeVisible();
    await closeGift(joiner);
  }

  // Everyone in it sees all three, organizer first, each in their own cloth, themselves as "You".
  // Cloths can repeat between people (63 of them), so each is matched to its owner, in roster order.
  const rosterCloths = [benSeed, annSeed, maxSeed].map((seed) => {
    const { pattern, dye } = clothFor(seed.memberId);
    return `${pattern}-${dye}`;
  });
  const seen: Record<string, string[]> = {
    ben: ["You", "Ann Whitfield", max],
    ann: ["Ben Okafor", "You", max],
    max: ["Ben Okafor", "Ann Whitfield", "You"],
  };
  for (const [who, page] of [
    ["ben", ben],
    ["ann", ann],
    ["max", maxPage],
  ] as const) {
    await page.reload();
    const detail = await openGift(page, lego);
    await expect(detail.getByRole("heading", { name: /^Group gift · 3 in/ })).toBeVisible();
    const people = groupPeople(detail);
    await expect(people).toHaveText(seen[who]);
    const cloths = await people
      .locator("svg.bundle")
      .evaluateAll((svgs) => svgs.map((svg) => svg.getAttribute("data-cloth")));
    expect(cloths, "Ben, Ann and Max, each in their own cloth").toEqual(rosterCloths);
    await closeGift(page);
  }

  // On Ben's sheet at 375px, Max's long name wraps onto several lines inside the block.
  await ben.setViewportSize({ width: 375, height: 812 });
  const wrapped = await openGift(ben, lego);
  await ben.evaluate(() => document.fonts.ready);
  const list = wrapped.getByRole("list", { name: /^Group gift/ });
  const maxName = groupPeople(wrapped).filter({ hasText: max }).locator("span");
  await expect(maxName).toHaveText(max);
  const lines = await maxName.evaluate(
    (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
  );
  expect(Math.round(lines), "Max's name wraps").toBeGreaterThanOrEqual(2);
  const listOverflow = await list.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(listOverflow, "the list doesn't scroll sideways").toBeLessThanOrEqual(0);
  const block = await list.boundingBox();
  const name = await maxName.boundingBox();
  const sheet = await wrapped.boundingBox();
  expect(name!.x + name!.width).toBeLessThanOrEqual(block!.x + block!.width);
  expect(block!.x + block!.width).toBeLessThanOrEqual(sheet!.x + sheet!.width);
  await shoot(ben, testInfo, "group-block-three");
  await closeGift(ben);

  // The actions still work from the sheet at 375px.
  await maxPage.setViewportSize({ width: 375, height: 812 });
  const detail = await openGift(maxPage, lego);
  await detail.getByRole("button", { name: "Leave group gift" }).click();
  await expect(detail.getByRole("button", { name: "Chip in" })).toBeVisible();
  await expect(detail.getByRole("list", { name: /^Group gift/ })).toHaveCount(0);
  await closeGift(maxPage);

  await ben.reload();
  const buying = await openGift(ben, lego);
  await expect(groupPeople(buying)).toHaveText(["You", "Ann Whitfield"]);
  await buying.getByRole("button", { name: "Mark bought" }).click();
  await expect(buying.getByText("Bought by you")).toBeVisible();
  await expect(groupPeople(buying)).toHaveText(["You", "Ann Whitfield"]);
  await ben.context().close();
  await maxPage.context().close();
});

test("group gift: chip in, owner sees nothing, bought, shopping lists", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  const [v60, socks, puzzle] = ANN_WISHES.map((w) => w.title);

  // Ben claims the V60 and opens it to chip-in.
  await openList(ben, "Ann Whitfield");
  await claim(ben, v60);
  const organizer = await openGift(ben, v60);
  await organizer.getByRole("button", { name: "Open to chip-in" }).click();
  await expect(organizer.getByText("Group gift · 1 in")).toBeVisible();
  await expect(groupPeople(organizer)).toHaveText(["You"]);
  await closeGift(ben);

  // Cal sees an open group gift and chips in.
  await openList(cal, "Ann Whitfield");
  await expect(wishItem(cal, v60)).toHaveAttribute("data-form", "chip-in");
  await expect(chipOf(cal, v60)).toHaveText("Ben · open to chip in");
  const joining = await openGift(cal, v60);
  await expect(joining.getByText("Ben Okafor is organizing.", { exact: false })).toBeVisible();
  await joining.getByRole("button", { name: "Chip in" }).click();
  await expect(joining.getByText("Group gift · 2 in · you're in")).toBeVisible();
  await expect(groupPeople(joining)).toHaveText(["Ben Okafor", "You"]);
  await expect(joining.getByRole("button", { name: "Leave group gift" })).toBeVisible();
  await shoot(cal, testInfo, "group-contributor-detail");
  await closeGift(cal);

  // Ann, whose wish it is, sees nothing of it.
  await ann.goto("/my-list");
  await expect(ann.getByText(v60)).toBeVisible();
  await expect(ann.locator(".claim-tag, .group-tag")).toHaveCount(0);
  await expect(ann.locator("[data-wish]")).toHaveCount(ANN_WISHES.length);
  await expect(wrapSignals(ann)).toHaveCount(0);
  await expect(ann.getByText(/bought|chip|group gift|getting it/i)).toHaveCount(0);
  await shoot(ann, testInfo, "group-owner-view");

  // Ben marks it bought, and gets two more gifts on his own: socks (bought) and the puzzle.
  await ben.reload();
  const buying = await openGift(ben, v60);
  await expect(buying.getByText("Group gift · 2 in")).toBeVisible();
  await buying.getByRole("button", { name: "Mark bought" }).click();
  await expect(buying.getByText("Bought by you")).toBeVisible();
  // Unclaiming now would drop Cal: it asks, and Ben keeps it.
  await buying.getByRole("button", { name: "Unclaim" }).click();
  const ask = buying.getByRole("alertdialog", { name: "Unclaim this gift?" });
  await expect(ask).toContainText("It's marked bought. 1 person chipped in");
  await shoot(ben, testInfo, "group-unclaim-confirm");
  await ask.getByRole("button", { name: "Keep it" }).click();
  await expect(buying.getByRole("button", { name: "Unclaim" })).toBeVisible();
  await closeGift(ben);
  await claim(ben, socks);
  await claim(ben, puzzle);

  // Ben's shopping list, from the family home: his two solo gifts count, the group gift doesn't.
  await ben.goto("/");
  await ben.getByRole("link", { name: "My shopping list" }).click();
  await expect(ben.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();
  const forAnn = ben.getByRole("list", { name: "Gifts for Ann Whitfield" });
  const socksRow = forAnn.getByRole("listitem").filter({ hasText: socks });
  await socksRow.getByRole("button", { name: "Bought" }).click();
  await expect(socksRow.getByRole("button", { name: "Bought" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const totals = ben.getByRole("region", { name: "Totals" });
  await expect(totals).toContainText("You're getting 2 gifts");
  await expect(totals).toContainText("for 1 person · 1 bought · $26 spent");
  await expect(totals).toContainText("Plus 1 group gift");
  const groupRow = forAnn.getByRole("listitem").filter({ hasText: v60 });
  await expect(groupRow).toContainText("Group");
  await expect(groupRow).toContainText("Bought");
  await expect(groupRow).toContainText("Group gift you organize · with Cal Whitfield");
  await expect(groupRow.getByRole("button", { name: "Bought" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(forAnn.getByRole("listitem").filter({ hasText: puzzle })).toContainText("No price");
  await shoot(ben, testInfo, "shopping-organizer");

  // Cal's, from the account page: in on Ben's gift, without the organizer's switch.
  await cal.goto("/account");
  await cal.getByRole("main").getByRole("link", { name: "My shopping list" }).click();
  await expect(cal.getByRole("region", { name: "Totals" })).toContainText(
    "You're in on 1 group gift",
  );
  const calRow = cal
    .getByRole("list", { name: "Gifts for Ann Whitfield" })
    .getByRole("listitem")
    .filter({ hasText: v60 });
  await expect(calRow).toContainText("Group gift · Ben Okafor organizes · you're in");
  await expect(calRow).toContainText("Bought");
  await expect(calRow.getByRole("button")).toHaveCount(0);
  await shoot(cal, testInfo, "shopping-contributor");

  // Cal leaves the group; Ben's list shows nobody else in.
  await openList(cal, "Ann Whitfield");
  const leaving = await openGift(cal, v60);
  await leaving.getByRole("button", { name: "Leave group gift" }).click();
  await expect(leaving.getByRole("button", { name: "Chip in" })).toBeVisible();
  await closeGift(cal);
  await ben.reload();
  await expect(groupRow).toContainText("Group gift you organize · nobody else in yet");

  // From a claimed gift's detail straight to the shopping list: the list must be usable, not left
  // inert behind the detail's modal, which stays in the hidden page after the navigation.
  await openList(ben, "Ann Whitfield");
  const fromDetail = await openGift(ben, puzzle);
  await fromDetail.getByRole("link", { name: "My shopping list" }).click();
  await expect(ben.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();
  const puzzleRow = forAnn.getByRole("listitem").filter({ hasText: puzzle });
  await puzzleRow.getByRole("button", { name: "Bought" }).click({ timeout: 10_000 });
  await expect(puzzleRow.getByRole("button", { name: "Bought" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(totals).toContainText("1 bought gift has no price");
  await ben.context().close();
  await cal.context().close();
});

/** Presses the Bought switch in `row` and returns the HTTP status of the server action it posts. */
async function pressBought(page: Page, row: Locator) {
  const posted = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined,
  );
  await row.getByRole("button", { name: "Bought" }).click();
  return (await posted).status();
}

test("a stale shopping list's Bought is a 404 once its claim is gone, and marks no newer claim", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  await cal.context().close();
  const socks = ANN_WISHES[1].title;
  const socksRow = (page: Page) =>
    page
      .getByRole("list", { name: "Gifts for Ann Whitfield" })
      .getByRole("listitem")
      .filter({ hasText: socks });

  await openList(ben, "Ann Whitfield");
  await claim(ben, socks);

  // Ben's shopping list, left open in a second tab.
  const stale = await ben.context().newPage();
  await stale.goto("/shopping");
  await expect(socksRow(stale).getByRole("button", { name: "Bought" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // In the first tab Ben unclaims the socks and claims them again: a new claim on the same wish.
  const detail = await openGift(ben, socks);
  await detail.getByRole("button", { name: "Unclaim" }).click();
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await closeGift(ben);

  // The old tab's Bought names the first claim: a 404, and the new claim isn't bought.
  expect(await pressBought(stale, socksRow(stale))).toBe(404);
  await ben.goto("/shopping");
  await expect(socksRow(ben).getByRole("button", { name: "Bought" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(ben.getByRole("region", { name: "Totals" })).toContainText("0 bought");

  // A fresh list in the second tab, then Ben leaves the family from the first: its Bought is a
  // 404 too, not a 200 with a reason.
  await stale.goto("/shopping");
  await expect(socksRow(stale).getByRole("button", { name: "Bought" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await ben.goto("/account");
  await ben.getByRole("button", { name: "Leave family" }).click();
  await ben.getByRole("dialog").getByRole("button", { name: "Leave family" }).click();
  await expect(ben.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);
  expect(await pressBought(stale, socksRow(stale))).toBe(404);
  await ben.context().close();
});

test("a shopping row wraps a long gift name at 375px, and a short one is still a full target", async ({
  page: ann,
}, testInfo) => {
  test.setTimeout(180_000);
  const long = "WirelessHeadphones2026";
  const items: Wish[] = [
    { title: long, url: "https://audio.example/headphones", priceCents: 249_99 },
    { title: "TV", url: "https://tv.example/tv", priceCents: 1_299_00 },
  ];
  const [annSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", kids: [{ name: "Maya", items }] },
  ]);
  await ann.setViewportSize({ width: 375, height: 812 });
  await signInAs(ann.context(), annSeed);
  // Ann may claim for the kid she manages; her shopping list then has both.
  await openList(ann, "Maya");
  await claim(ann, long);
  await claim(ann, "TV");

  await ann.goto("/shopping");
  const rows = ann.getByRole("list", { name: "Gifts for Maya" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await ann.evaluate(() => document.fonts.ready);
  // Soft, so one run reports both rows.
  expect.soft(await ann.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const longRow = rows.filter({ hasText: long });
  const price = await longRow.getByText("$249.99").boundingBox();
  expect.soft(price!.x + price!.width, "the price stays on screen").toBeLessThanOrEqual(375);

  const tv = await rows
    .filter({ hasText: "TV" })
    .getByRole("link", { name: "TV", exact: true })
    .boundingBox();
  expect.soft(tv!.width, "TV link width").toBeGreaterThanOrEqual(44);
  expect.soft(tv!.height, "TV link height").toBeGreaterThanOrEqual(44);
  await shoot(ann, testInfo, "shopping-long-name");
});
