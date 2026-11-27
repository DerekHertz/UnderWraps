import {
  expect as baseExpect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { KITE, LAMP, MUG, startFixtureShop, type FixtureShop } from "./fixture-shop";
import { TEST_AUTH_URL } from "./servers";

// Bulk import and sharing (#59): paste many links, review each as a draft wish, add or discard it;
// and open /add?url=... (what the Android share target and the iPhone Shortcut send). Product pages
// come from the pretend shop on 127.0.0.1 (./fixture-shop.ts), reached through the test-mode
// exception in src/links/test-fixture.ts; signed in with the test sign-in on `next dev`.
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

async function signIn(page: Page, email: string, name: string) {
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
}

/** A new fake user with a family, on their empty My list. Returns their email. */
async function ownerOnMyList(page: Page, testInfo: TestInfo, name: string) {
  const email = `${name.toLowerCase()}-${runId(testInfo)}@example.test`;
  await page.goto("/");
  await signIn(page, email, name);
  await page.getByLabel("Family name").fill(`${name} test`);
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `The ${name} test family` }),
  ).toBeVisible();
  await page.goto("/my-list");
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  return email;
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
    style: "nextjs-portal { display: none !important }",
  });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

/** The picture box inside `scope` has loaded a real image. */
async function expectPicture(scope: Locator) {
  const img = scope.locator("[data-product-image] img").first();
  await expect(img).toBeVisible();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
}

const link = (product: { path: string }) => `${shop.origin}${product.path}`;
const fetches = (product: { path: string }) =>
  shop.requests.filter((r) => r.path === product.path).length;

test("paste links among other text, review the drafts, add two and discard one", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Morgan");
  const before = PRODUCTS_FETCHED();
  await page.getByTestId("import-wishes").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Add wishes from links" }),
  ).toBeVisible();

  const pasted = `Gift ideas (from my notes)
1. Mug: ${link(MUG)}, the speckled one
2. Kite (${link(KITE)}) for the beach
3. ${link(LAMP)}.
Also the mug again: ${link(MUG)} and socks, no link`;
  await page.getByRole("textbox", { name: "Links", exact: true }).fill(pasted);
  await expect(page.getByTestId("link-count")).toHaveText("3 links found. Left out 1 repeat.");
  await page.getByRole("button", { name: "Look them up" }).click();
  await expect(page.getByTestId("import-status")).toHaveText(
    "Added 3 drafts. Looking them up now. Left out 1 repeat.",
  );

  const drafts = page.getByRole("list", { name: "Drafts" });
  const draft = (title: string) => drafts.getByRole("form", { name: title });
  for (const product of [MUG, KITE, LAMP]) {
    await expect(draft(product.title).getByLabel("What is it?")).toHaveValue(product.title);
    await expect(draft(product.title).getByLabel("Price")).toHaveValue(product.price);
    await expect(draft(product.title).getByLabel(/Picture link/)).toHaveValue(
      `${link(product)}.svg`,
    );
  }
  await expectPicture(draft(LAMP.title));
  await shoot(page, testInfo, "import-drafts");

  // Nothing is on the list yet.
  expect(await page.request.get("/my-list").then((r) => r.text())).not.toContain(MUG.title);

  // Edit the mug (name, note, top wish) and add it.
  const mug = draft(MUG.title);
  await mug.getByLabel("What is it?").fill(`${MUG.title}, blue`);
  await mug.getByLabel(/Note for your family/).fill("The blue one, please");
  await mug.getByRole("checkbox", { name: "Top wish" }).check();
  await mug.getByRole("button", { name: "Add to my list" }).click();
  await expect(mug).toBeHidden();
  await expect(page.getByTestId("drafts-status")).toHaveText("Added to my list.");

  // Discard the kite.
  await draft(KITE.title).getByRole("button", { name: "Discard" }).click();
  await expect(draft(KITE.title)).toBeHidden();

  // The rest, all at once.
  await page.getByRole("button", { name: "Add all 1" }).click();
  await expect(page.getByText("Added 1 wish to my list.")).toBeVisible();
  await expect(drafts).toBeHidden();
  await shoot(page, testInfo, "import-done");

  await page.getByRole("link", { name: "See my list" }).click();
  const cards = page.getByRole("list", { name: "My wishes" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(`Top wish${MUG.title}, blue`);
  await expect(cards.first()).toContainText("The blue one, please");
  await expect(cards.first()).toContainText(MUG.shown);
  await expect(cards.nth(1)).toContainText(LAMP.title);
  await expect(cards.nth(1)).toContainText(LAMP.shown);
  await expectPicture(cards.first());
  await expect(page.getByText(KITE.title)).toHaveCount(0);
  await shoot(page, testInfo, "import-saved");

  // Each page was fetched once, by the server, for this import.
  expect(PRODUCTS_FETCHED() - before).toBe(3);
});

function PRODUCTS_FETCHED() {
  return [MUG, KITE, LAMP].reduce((n, p) => n + fetches(p), 0);
}

test("drafts wait across a reload and a visit to My list", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Quinn");
  await page.goto("/my-list/import");
  await page.getByRole("textbox", { name: "Links", exact: true }).fill(link(KITE));
  await page.getByRole("button", { name: "Look them up" }).click();
  const kite = page.getByRole("form", { name: KITE.title });
  await expect(kite.getByLabel("What is it?")).toHaveValue(KITE.title);

  await page.reload();
  await expect(kite.getByLabel("Price")).toHaveValue(KITE.price);

  await page.goto("/my-list");
  await expect(page.getByText("1 imported wish is waiting for you to check.")).toBeVisible();
  await page.getByRole("link", { name: "Review it" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Add wishes from links" }),
  ).toBeVisible();
  await expect(kite).toBeVisible();
});

test("/add?url= opens a new wish with the link looked up; add a note and a top wish", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Rowan");
  await page.goto(`/add?url=${encodeURIComponent(link(MUG))}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Add a wish" })).toBeVisible();
  await expect(sheet.getByLabel("Product link")).toHaveValue(link(MUG));
  await expect(sheet.getByTestId("link-lookup")).toHaveText(
    "Filled in from the link. Check it over.",
  );
  await expect(sheet.getByLabel("What is it?")).toHaveValue(MUG.title);
  await expect(sheet.getByLabel("Price")).toHaveValue(MUG.price);
  await expectPicture(sheet);
  // The address is plain My list again, so a reload doesn't open the sheet twice.
  await expect(page).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await sheet.getByLabel(/Note for your family/).fill("Any colour");
  await sheet.getByRole("checkbox", { name: "Top wish" }).check();
  await shoot(page, testInfo, "share-add-filled");

  await sheet.getByRole("button", { name: "Add to my list" }).click();
  await expect(sheet).toBeHidden();
  const card = page.getByRole("list", { name: "My wishes" }).getByRole("listitem");
  await expect(card).toContainText(`Top wish${MUG.title}`);
  await expect(card).toContainText("Any colour");
  await page.reload();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("a text-only share (many Android apps) uses the first link in the text", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Sage");
  const text = `Look at this! ${link(KITE)} — and ${link(LAMP)}`;
  await page.goto(`/add?${new URLSearchParams({ url: "", text })}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Product link")).toHaveValue(link(KITE));
  await expect(sheet.getByLabel("What is it?")).toHaveValue(KITE.title);
});

test("a share without a usable link opens an empty form that says why", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Tatum");
  const before = shop.requests.length;
  await page.goto(`/add?url=${encodeURIComponent("javascript:alert(document.cookie)")}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("alert")).toHaveText(
    "That share didn't include a web link we can use, so fill this in yourself.",
  );
  await expect(sheet.getByLabel("Product link")).toHaveValue("");
  await expect(sheet.getByTestId("link-lookup")).toHaveAttribute("data-state", "idle");
  expect(shop.requests.length).toBe(before);
});

test("signed out, /add?url= goes through sign-in and comes back to the shared link", async ({
  page,
  context,
}, testInfo) => {
  test.slow();
  const email = await ownerOnMyList(page, testInfo, "Uma");
  await context.clearCookies();

  const shared = `/add?url=${encodeURIComponent(link(LAMP))}`;
  await page.goto(shared);
  await expect(page).toHaveURL(
    `${TEST_AUTH_URL}/sign-in?${new URLSearchParams({ callbackUrl: shared })}`,
  );
  await signIn(page, email, "Uma");
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Product link")).toHaveValue(link(LAMP));
  await expect(sheet.getByLabel("What is it?")).toHaveValue(LAMP.title);
  await expect(page).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await shoot(page, testInfo, "share-after-sign-in");
});

test("the iPhone Shortcut help names this site's /add link", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Vic");
  await page.goto("/my-list/import");
  await page.getByRole("link", { name: "Send links from your phone's share button" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Send links from your phone" }),
  ).toBeVisible();
  await expect(page.getByTestId("shortcut-url")).toHaveText(`${TEST_AUTH_URL}/add?url=`);
  await shoot(page, testInfo, "share-help");
});
