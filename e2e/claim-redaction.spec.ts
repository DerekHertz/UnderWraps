import {
  expect as baseExpect,
  test,
  type Browser,
  type Page,
  type Response,
  type TestInfo,
} from "@playwright/test";
import { TEST_AUTH_URL } from "./servers";

// Claims and their redaction (#9), as fake users of one family (test sign-in, next dev). The owner
// test records every document, RSC and server action response the owner's browser receives and
// looks for the claim in each one.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

type Wish = { title: string; url: string; priceCents?: number | null; note?: string | null };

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

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signInHere(page: Page, email: string, name: string) {
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
}

/** Another person on the same device size, with their own cookies. */
async function newPerson(browser: Browser, testInfo: TestInfo) {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: TEST_AUTH_URL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  return context.newPage();
}

/**
 * The Whitfields: Ann creates the family with her wishes and Maya (a kid she manages, with hers),
 * then Ben and Cal join through her invite link.
 */
async function whitfields(ann: Page, browser: Browser, testInfo: TestInfo) {
  const run = runId(testInfo);
  await ann.goto("/");
  await signInHere(ann, `ann-${run}@example.test`, "Ann Whitfield");
  await ann.getByLabel("Family name").fill("Whitfield");
  await ann.getByRole("button", { name: "Create family" }).click();
  await expect(ann.getByRole("heading", { level: 1, name: "The Whitfield family" })).toBeVisible();
  await ann.goto("/test/seed-list");
  await ann
    .getByLabel("Seed JSON")
    .fill(JSON.stringify({ items: ANN_WISHES, kids: [{ name: "Maya", items: MAYA_WISHES }] }));
  await ann.getByRole("button", { name: "Seed" }).click();
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/`);
  await ann.goto("/settings");
  const link = await ann.getByLabel("Invite link").inputValue();

  const join = async (name: string) => {
    const page = await newPerson(browser, testInfo);
    await page.goto(link);
    await signInHere(page, `${name.split(" ")[0].toLowerCase()}-${run}@example.test`, name);
    await page.getByRole("button", { name: "Join the family" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "The Whitfield family" }),
    ).toBeVisible();
    return page;
  };
  const ben = await join("Ben Okafor");
  const cal = await join("Cal Whitfield");
  return { ben, cal };
}

/** Opens `name`'s list from the family home; returns their member id. */
async function openList(page: Page, name: string) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: `${name}'s list` })).toBeVisible();
  return page.url().slice(page.url().lastIndexOf("/") + 1);
}

function tile(page: Page, title: string) {
  return page.locator("button.gift").filter({ hasText: title });
}

/** Unties `title` and returns its detail. */
async function openGift(page: Page, title: string) {
  await tile(page, title).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading", { name: title })).toBeVisible();
  return detail;
}

async function closeGift(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

/** `page` claims `title` on the list it has open, from the gift's detail. */
async function claim(page: Page, title: string) {
  const detail = await openGift(page, title);
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
  await closeGift(page);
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

type Captured = { url: string; method: string; kind: "html" | "rsc"; body: string };

/** Records every HTML and RSC response (pages, navigations, prefetches, server actions). */
function recordResponses(page: Page) {
  const pending: Promise<Captured | null>[] = [];
  page.on("response", (response: Response) => {
    const type = response.headers()["content-type"] ?? "";
    const kind: Captured["kind"] | null = type.includes("text/html")
      ? "html"
      : type.includes("text/x-component")
        ? "rsc"
        : null;
    if (!kind) return;
    pending.push(
      response
        .text()
        .then((body): Captured => ({
          url: response.url(),
          method: response.request().method(),
          kind,
          body,
        }))
        .catch(() => null),
    );
  });
  return async () => (await Promise.all(pending)).filter((r): r is Captured => r !== null);
}

test("owner payload has no claim data", async ({ page: ann, browser }, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await whitfields(ann, browser, testInfo);
  const annId = await openList(ben, "Ann Whitfield");
  await claim(ben, ANN_WISHES[0].title);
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
  await ann.getByRole("button", { name: `Edit ${ANN_WISHES[1].title}` }).click();
  const sheet = ann.getByRole("dialog");
  await sheet.getByLabel("Price").fill("27");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toBeHidden();
  await expect(ann.getByText("$27")).toBeVisible();
  await expect(ann.locator(".claim-tag")).toHaveCount(0);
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
    expect(r.body, `${r.method} ${r.kind} ${r.url}`).not.toContain("Ben Okafor");
  }
  for (const r of all) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    expect(r.body, where).not.toContain(claimId);
    expect(r.body.match(/.{0,80}claim.{0,80}/gi) ?? [], where).toEqual([]);
  }

  // The claim is still there for everyone else.
  await openList(cal, "Ann Whitfield");
  await expect(tile(cal, ANN_WISHES[0].title)).toContainText("Ben Okafor is getting it");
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
  await expect(tile(ben, v60)).toContainText("Claimed by you");
  await expect(tile(ben, ANN_WISHES[1].title).locator(".claim-tag")).toHaveCount(0);
  await shoot(ben, testInfo, "claimed-by-me");

  // Cal sees who has it, and can't take it. Nothing of Ben's own view reaches Cal.
  await openList(cal, "Ann Whitfield");
  await expect(tile(cal, v60)).toContainText("Ben Okafor is getting it");
  await expect(cal.getByText("Claimed by you")).toHaveCount(0);
  const calDetail = await openGift(cal, v60);
  await expect(calDetail.getByText("Ben Okafor is getting this")).toBeVisible();
  await expect(calDetail.getByRole("button", { name: "I'll get this" })).toBeDisabled();
  await shoot(cal, testInfo, "claimed-by-other-detail");
  await closeGift(cal);
  await shoot(cal, testInfo, "claimed-by-other");

  // A second tab of Ben's, left open on the list while he still has the claim.
  const staleTab = await ben.context().newPage();
  await openList(staleTab, "Ann Whitfield");
  await expect(tile(staleTab, v60)).toContainText("Claimed by you");

  // Ben changes his mind: the wish is open again for Cal.
  const again = await openGift(ben, v60);
  await again.getByRole("button", { name: "Unclaim" }).click();
  await expect(again.getByRole("button", { name: "I'll get this" })).toBeEnabled();
  await closeGift(ben);
  await expect(tile(ben, v60).locator(".claim-tag")).toHaveCount(0);
  await cal.reload();
  await expect(tile(cal, v60).locator(".claim-tag")).toHaveCount(0);

  // The stale tab still offers Unclaim. Pressing it changes nothing and catches the tab up.
  const stale = await openGift(staleTab, v60);
  await expect(stale.getByText("Claimed by you")).toBeVisible();
  await stale.getByRole("button", { name: "Unclaim" }).click();
  await expect(stale.getByText("Only the person who claimed it can unclaim it.")).toBeVisible();
  await expect(stale.getByRole("button", { name: "I'll get this" })).toBeEnabled();
  await expect(stale.getByText("Claimed by you")).toHaveCount(0);
  await shoot(staleTab, testInfo, "stale-unclaim-detail");
  await cal.reload();
  await expect(tile(cal, v60).locator(".claim-tag")).toHaveCount(0);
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
  await expect(tile(ann, MAYA_WISHES[0].title)).toContainText("Ben Okafor is getting it");
  await claim(ann, MAYA_WISHES[1].title);
  await expect(tile(ann, MAYA_WISHES[1].title)).toContainText("Claimed by you");
  await expect(tile(ann, MAYA_WISHES[2].title).locator(".claim-tag")).toHaveCount(0);
  await shoot(ann, testInfo, "manager-view");

  await openList(cal, "Maya");
  await expect(tile(cal, MAYA_WISHES[1].title)).toContainText("Ann Whitfield is getting it");
  await ben.context().close();
  await cal.context().close();
});
