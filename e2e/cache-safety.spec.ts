import {
  expect as baseExpect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { recordResponses } from "./responses";
import { TEST_AUTH_URL } from "./servers";

// Instant navigation must not mean stale or shared claims (#75). Pages a person has left stay in
// the client's router cache, and Back and Forward bring them back from it; neither may show an
// owner a claim, nor show a giver a gift as still open after someone else claimed it (a
// double-buy). Fake users of one family (test sign-in, next dev), like e2e/claim-redaction.spec.ts.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const WISHES = [
  { title: "Enamel camp mugs", url: "https://camp.example/mugs", priceCents: 28_00 },
  { title: "Field guide to mushrooms", url: "https://books.example/mushrooms", priceCents: 19_00 },
  { title: "Wool blanket", url: "https://home.example/blanket", priceCents: 120_00 },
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

const FAMILY_HEADING = { level: 1, name: "The Lindqvist family", exact: true } as const;

/** Ann starts the family with her wishes; Ben and Cal join through her invite link. */
async function lindqvists(ann: Page, browser: Browser, testInfo: TestInfo) {
  const run = runId(testInfo);
  await ann.goto("/");
  await signInHere(ann, `ann-${run}@example.test`, "Ann Lindqvist");
  await ann.getByLabel("Family name").fill("Lindqvist");
  await ann.getByRole("button", { name: "Create family" }).click();
  await expect(ann.getByRole("heading", FAMILY_HEADING)).toBeVisible();
  await ann.goto("/test/seed-list");
  await ann.getByLabel("Seed JSON").fill(JSON.stringify({ items: WISHES }));
  await ann.getByRole("button", { name: "Seed" }).click();
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/`);
  await ann.goto("/settings");
  const link = await ann.getByLabel("Invite link").inputValue();
  const join = async (name: string) => {
    const page = await newPerson(browser, testInfo);
    await page.goto(link);
    await signInHere(page, `${name.split(" ")[0].toLowerCase()}-${run}@example.test`, name);
    await page.getByRole("button", { name: "Join the family" }).click();
    await expect(page.getByRole("heading", FAMILY_HEADING)).toBeVisible();
    return page;
  };
  return { ben: await join("Ben Okafor"), cal: await join("Cal Lindqvist") };
}

function tile(page: Page, title: string) {
  return page.locator("button.gift").filter({ hasText: title });
}

/** `page` claims `title` on Ann's list, opening it fresh. */
async function claimOnAnnsList(page: Page, title: string) {
  await page.goto("/");
  await page.getByRole("link", { name: /^Ann Lindqvist/ }).click();
  await tile(page, title).click();
  const detail = page.getByRole("dialog");
  await detail.getByRole("button", { name: "I'll get this" }).click();
  await expect(detail.getByText("Claimed by you")).toBeVisible();
}

/**
 * A tap home on the brand link: a client navigation, leaving the page in the router cache. (On a
 * phone, next dev's own badge covers the bottom bar's Family link.)
 */
async function tapFamily(page: Page) {
  await page.getByRole("banner").getByRole("link", { name: "Under Wraps" }).click();
  await expect(page.getByRole("heading", FAMILY_HEADING)).toBeVisible();
}

test("owner: a claim made while they browse never reaches them by tap, Back or Forward", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await lindqvists(ann, browser, testInfo);
  await cal.context().close();

  const responses = recordResponses(ann);
  const myList = ann.getByRole("heading", { level: 1, name: "My list" });
  await ann.goto("/my-list");
  await expect(myList).toBeVisible();
  await tapFamily(ann);
  // Ben claims while Ann's My list sits in her router cache.
  await claimOnAnnsList(ben, WISHES[0].title);

  await ann
    .getByRole("main")
    .getByRole("link", { name: /^My list/ })
    .click();
  await expect(myList).toBeVisible();
  await ann.goBack();
  await expect(ann.getByRole("heading", FAMILY_HEADING)).toBeVisible();
  await ann.goForward();
  await expect(myList).toBeVisible();
  await expect(ann.getByText(WISHES[0].title)).toBeVisible();
  await expect(ann.locator(".claim-tag")).toHaveCount(0);
  await expect(ann.locator("main").filter({ visible: true })).not.toContainText("Ben Okafor");

  const all = await responses();
  expect(all.length).toBeGreaterThan(0);
  for (const r of all) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    expect(r.body.match(/.{0,80}claim.{0,80}/gi) ?? [], where).toEqual([]);
    if (new URL(r.url).pathname === "/my-list") expect(r.body, where).not.toContain("Ben Okafor");
  }
  await ben.context().close();
});

test("giver: someone else's claim shows on the next tap, Back and Forward", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const { ben, cal } = await lindqvists(ann, browser, testInfo);
  const annsRow = cal.getByRole("link", { name: /^Ann Lindqvist/ });
  const annsList = cal.getByRole("heading", { level: 1, name: "Ann Lindqvist's list" });

  // A tap: Cal had Ann's list open, went home, Ben claimed, Cal taps Ann again.
  await cal.goto("/");
  await annsRow.click();
  await expect(tile(cal, WISHES[0].title)).toBeVisible();
  await tapFamily(cal);
  await claimOnAnnsList(ben, WISHES[0].title);
  await annsRow.click();
  await expect(annsList).toBeVisible();
  await expect(tile(cal, WISHES[0].title)).toContainText("Ben Okafor");

  // Forward: Cal goes Back home, Ben claims another, Cal presses Forward to Ann's list.
  await cal.goBack();
  await expect(cal.getByRole("heading", FAMILY_HEADING)).toBeVisible();
  await claimOnAnnsList(ben, WISHES[1].title);
  await cal.goForward();
  await expect(annsList).toBeVisible();
  await expect(tile(cal, WISHES[1].title)).toContainText("Ben Okafor");

  // Back: Cal taps home from Ann's list, Ben claims the last, Cal presses Back to Ann's list.
  await tapFamily(cal);
  await claimOnAnnsList(ben, WISHES[2].title);
  await cal.goBack();
  await expect(annsList).toBeVisible();
  await expect(tile(cal, WISHES[2].title)).toContainText("Ben Okafor");

  await ben.context().close();
  await cal.context().close();
});
