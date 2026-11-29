import {
  expect as baseExpect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import {
  FIXTURE_HOST,
  LONG_FIXTURE_HOST,
  MUG,
  startFixtureShop,
  type FixtureShop,
} from "./fixture-shop";
import { bundleOf } from "./bundles";
import { TEST_AUTH_URL } from "./servers";

// Link autofill (#51): paste a product link in the wish editor and the name, price and picture fill
// in from the page. The page comes from a pretend shop on 127.0.0.1 (./fixture-shop.ts), reached
// through the test-mode exception in src/links/test-fixture.ts; signed in with the test sign-in on
// `next dev` (e2e/servers.ts), so waits are longer than the default.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

let shop: FixtureShop;
test.beforeAll(async () => {
  shop = await startFixtureShop();
});
test.afterAll(async () => {
  await shop.close();
});

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new fake user with a family, on their empty My list. */
async function ownerOnMyList(page: Page, testInfo: TestInfo, name: string) {
  await page.goto("/");
  const signIn = page.getByRole("form", { name: "Test sign-in" });
  await signIn
    .getByLabel("Test email")
    .fill(`${name.toLowerCase()}-${runId(testInfo)}@example.test`);
  await signIn.getByLabel("Test name").fill(name);
  await signIn.getByRole("button", { name: "Sign in as test user" }).click();
  await page.getByLabel("Family name").fill(`${name} test`);
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `The ${name} test family` }),
  ).toBeVisible();
  await page.goto("/my-list");
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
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

async function openAdd(page: Page) {
  await page.getByTestId("add-wish").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Add a wish" })).toBeVisible();
  return sheet;
}

/** Pastes `text` into the link field from the real clipboard, as a user would. */
async function pasteLink(page: Page, sheet: Locator, text: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await sheet.getByLabel("Product link").focus();
  await page.keyboard.press("ControlOrMeta+V");
  await expect(sheet.getByLabel("Product link")).toHaveValue(text);
}

/**
 * Each of the `count` picture boxes inside `scope` has loaded a real image: on a bundle or a pile,
 * its one; in the new-wish sheet, two (the picture field's and the preview bundle's).
 */
async function expectPicture(scope: Locator, count = 1) {
  const imgs = scope.locator("[data-product-image] img");
  await expect(imgs).toHaveCount(count);
  for (const img of await imgs.all()) {
    await expect(img).toBeVisible();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
}

const FILLED = `Found it on ${FIXTURE_HOST}. Fix anything that looks off.`;

test("pasting a product link fills in the name, price and picture", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Jordan");
  const sheet = await openAdd(page);
  await pasteLink(page, sheet, `${shop.origin}/mug`);

  await expect(sheet.getByRole("status")).toHaveText(FILLED);
  await expect(sheet.getByLabel("What is it?")).toHaveValue(MUG.title);
  await expect(sheet.getByLabel("Price")).toHaveValue(MUG.price);
  await expect(sheet.getByLabel(/Picture link/)).toHaveValue(`${shop.origin}/mug.svg`);
  await expectPicture(sheet, 2);
  // Everything stays editable.
  await sheet.getByLabel("What is it?").fill(`${MUG.title}, blue`);
  await shoot(page, testInfo, "autofill-filled");

  await sheet.getByRole("button", { name: "Add to my list" }).click();
  await expect(sheet).toBeHidden();
  const card = page.getByRole("list", { name: "My wishes" }).getByRole("listitem");
  await expect(card).toContainText(`${MUG.title}, blue`);
  await expect(card).toContainText(MUG.shown);
  await expectPicture(card);
  await shoot(page, testInfo, "autofill-saved");

  // The server fetched the page once, with no cookies.
  expect(shop.requests.filter((r) => r.path === "/mug")).toEqual([{ path: "/mug", cookie: false }]);
});

test("a shop's long name wraps inside the new-wish sheet on a 375px phone", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "a phone-width layout");
  test.slow();
  await page.setViewportSize({ width: 375, height: 812 });
  await ownerOnMyList(page, testInfo, "Quinn");
  const sheet = await openAdd(page);
  await pasteLink(page, sheet, `http://${LONG_FIXTURE_HOST}:${shop.port}${MUG.path}`);
  await expect(sheet.getByRole("status")).toHaveText(
    `Found it on ${LONG_FIXTURE_HOST}. Fix anything that looks off.`,
  );
  const width = await sheet.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(width.scroll).toBe(width.client);
  const status = (await sheet.getByRole("status").boundingBox())!;
  expect(status.x + status.width).toBeLessThanOrEqual(375);
});

test("autofill never overwrites what the user typed", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Riley");
  const sheet = await openAdd(page);
  await sheet.getByLabel("What is it?").fill("Mug for Dad");
  await sheet.getByLabel("Price").fill("30");
  await pasteLink(page, sheet, `${shop.origin}/mug`);

  await expect(sheet.getByRole("status")).toHaveText(FILLED);
  await expect(sheet.getByLabel("What is it?")).toHaveValue("Mug for Dad");
  await expect(sheet.getByLabel("Price")).toHaveValue("30");
  // Only the empty field was filled.
  await expect(sheet.getByLabel(/Picture link/)).toHaveValue(`${shop.origin}/mug.svg`);
});

test("a link to a private address fills nothing and is never fetched", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Sam");
  const sheet = await openAdd(page);
  const before = shop.requests.length;
  // The status line holds its space before any answer, so the answer never pushes the form's
  // buttons down under a finger.
  const status = sheet.getByTestId("link-lookup");
  const statusHeight = async () => (await status.boundingBox())!.height;
  const idleHeight = await statusHeight();
  await pasteLink(page, sheet, `http://127.0.0.1:${shop.port}/mug`);
  await expect(sheet.getByRole("status")).toHaveText(
    "Couldn't read details from that link. Fill them in yourself.",
  );
  // The longest answer, even wrapped to two lines on a phone, fits the space held for it.
  expect(await statusHeight()).toBe(idleHeight);
  await expect(sheet.getByLabel("What is it?")).toHaveValue("");
  expect(shop.requests.length).toBe(before);
});

test("a broken picture falls back to the plain window, on both piles and in the detail", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Avery");
  const wishes = [
    { title: "Box kite", url: "https://toys.example/kite", imageUrl: `${shop.origin}/broken.png` },
    { title: MUG.title, url: `${shop.origin}/mug`, imageUrl: `${shop.origin}/mug.svg` },
  ];
  await page.goto("/test/seed-list");
  await page
    .getByLabel("Seed JSON")
    .fill(JSON.stringify({ items: wishes, kids: [{ name: "Robin", items: wishes }] }));
  await page.getByRole("button", { name: "Seed" }).click();
  await expect(page).toHaveURL(`${TEST_AUTH_URL}/`);

  // The owner's own pile.
  await page.goto("/my-list");
  const cards = page.getByRole("list", { name: "My wishes" }).getByRole("listitem");
  await expectPicture(cards.filter({ hasText: MUG.title }));
  await expect(cards.filter({ hasText: "Box kite" }).locator("[data-product-image]")).toHaveCount(
    0,
  );

  // Robin's list as the family sees it: bundles, then the opened wish.
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: /^Robin/ })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Robin", exact: true })).toBeVisible();
  const tile = (title: string) => bundleOf(page, title);
  await expectPicture(tile(MUG.title));
  await expect(tile("Box kite").locator("[data-product-image]")).toHaveCount(0);
  await expect(tile("Box kite").locator(".photo.none")).toBeVisible();
  await shoot(page, testInfo, "picture-tiles");

  await tile("Box kite").click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading", { name: "Box kite" })).toBeVisible();
  await expect(detail.locator("[data-product-image]")).toHaveCount(0);
  await detail.getByRole("button", { name: "Close", exact: true }).click();
  await expect(detail).toBeHidden();

  await tile(MUG.title).click();
  await expect(detail.getByRole("heading", { name: MUG.title })).toBeVisible();
  await expectPicture(detail);
  await shoot(page, testInfo, "picture-detail");
});
