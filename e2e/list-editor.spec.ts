import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";
import { TEST_AUTH_URL } from "./servers";

// The owner's list editor, signed in with the test-only sign-in on `next dev` (e2e/servers.ts).
// The dev server compiles each route on first visit, so waits are longer than the default.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new fake user with a family, on their empty My list. */
async function ownerOnMyList(page: Page, testInfo: TestInfo, name: string) {
  const run = runId(testInfo);
  await page.goto("/");
  const signIn = page.getByRole("form", { name: "Test sign-in" });
  await signIn.getByLabel("Test email").fill(`${name.toLowerCase()}-${run}@example.test`);
  await signIn.getByLabel("Test name").fill(name);
  await signIn.getByRole("button", { name: "Sign in as test user" }).click();
  await page.getByLabel("Family name").fill(`${name} test`);
  await page.getByRole("button", { name: "Create family" }).click();
  // Exact: "Start your family", on screen before the create lands, also ends in "family".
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
  expect(overflow).toBe(0);
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ path: testInfo.outputPath(file), animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

function editor(page: Page) {
  return page.getByRole("dialog");
}

type Wish = { url: string; title: string; price?: string; note?: string };

async function fillWish(page: Page, wish: Wish) {
  const sheet = editor(page);
  await sheet.getByLabel("Product link").fill(wish.url);
  await sheet.getByLabel("What is it?").fill(wish.title);
  await sheet.getByLabel("Price").fill(wish.price ?? "");
  await sheet.getByLabel(/Note for your family/).fill(wish.note ?? "");
}

async function addWish(page: Page, wish: Wish) {
  await page.getByRole("button", { name: /^Add a( first)? wish$/ }).click();
  await expect(editor(page).getByRole("heading", { name: "Add a wish" })).toBeVisible();
  await fillWish(page, wish);
  await editor(page).getByRole("button", { name: "Add to my list" }).click();
  await expect(editor(page)).toBeHidden();
}

function wishes(page: Page) {
  return page.getByRole("list", { name: "My wishes" }).getByRole("listitem");
}

/** Unties the wish whose text includes `title` (#71) and returns its edit sheet. */
async function openWish(page: Page, title: string) {
  await wishes(page).filter({ hasText: title }).locator("button.wrap").click();
  await expect(editor(page).getByRole("heading", { name: "Edit wish" })).toBeVisible();
  return editor(page);
}

/** Opens the wish and asks to remove it: the sheet asks "Remove this wish?". */
async function askToRemove(page: Page, title: string) {
  const sheet = await openWish(page, title);
  await sheet.getByRole("button", { name: /^Remove / }).click();
  await expect(sheet.getByRole("heading", { name: "Remove this wish?" })).toBeVisible();
}

test("add item with URL and price, edit it, delete it", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Jordan");
  await expect(page.getByRole("heading", { name: "Nothing on your list yet" })).toBeVisible();
  await shoot(page, testInfo, "empty-list");

  await addWish(page, {
    url: "https://www.rei.com/product/218439/hydro-flask-32-oz",
    title: "Hydro Flask 32 oz wide mouth bottle",
    price: "$44.95",
    note: "Agave or Indigo, not black please.",
  });
  await expect(wishes(page)).toHaveCount(1);
  // On the pile: an open bundle with its title and price. The rest is a tap away.
  const card = wishes(page).first();
  await expect(card).toContainText("Hydro Flask 32 oz wide mouth bottle");
  await expect(card).toContainText("$44.95");
  await expect(card.locator("button.wrap")).toHaveAccessibleName(
    "Hydro Flask 32 oz wide mouth bottle, $44.95. Open to edit.",
  );
  await expect(page.getByText("1 wish,", { exact: false })).toBeVisible();

  // Edit: the bundle opens to the form with the saved values, price back in dollars.
  const sheet = await openWish(page, "Hydro Flask 32 oz wide mouth bottle");
  await expect(sheet.getByLabel("What is it?")).toHaveValue("Hydro Flask 32 oz wide mouth bottle");
  await expect(sheet.getByLabel("Price")).toHaveValue("44.95");
  await expect(sheet.getByLabel(/^Note/)).toHaveValue("Agave or Indigo, not black please.");
  await expect(sheet.getByLabel("Product link")).toHaveValue(
    "https://www.rei.com/product/218439/hydro-flask-32-oz",
  );
  await sheet.getByLabel("What is it?").fill("Hydro Flask 40 oz");
  await sheet.getByLabel("Price").fill("49");
  await sheet.getByLabel("Product link").fill("hydroflask.com/40-oz");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toBeHidden();
  await expect(wishes(page)).toHaveCount(1);
  await expect(card).toContainText("Hydro Flask 40 oz");
  await expect(card).toContainText("$49");
  await openWish(page, "Hydro Flask 40 oz");
  await expect(editor(page).getByLabel("Product link")).toHaveValue("https://hydroflask.com/40-oz");
  await editor(page).getByRole("button", { name: "Cancel" }).click();
  await expect(editor(page)).toBeHidden();

  // A filled list for the screenshots, then it survives a reload.
  await addWish(page, {
    url: "https://www.patagonia.com/product/mens-better-sweater",
    title: "Patagonia Better Sweater, men's M, navy",
    price: "139",
    note: "Quarter-zip, not the full zip.",
  });
  await addWish(page, {
    url: "https://aeropress.com/products/aeropress-go",
    title: "AeroPress Go travel coffee press",
    price: "39.95",
  });
  await addWish(page, {
    url: "https://bookshop.org/p/books/sapiens-a-graphic-history",
    title: "Sapiens: A Graphic History, vol. 3",
  });
  await page.reload();
  await expect(wishes(page)).toHaveCount(4);
  await expect(page.getByText("4 wishes,", { exact: false })).toBeVisible();
  await shoot(page, testInfo, "filled-list");

  // Delete asks first; "Keep it" keeps it.
  await askToRemove(page, "Patagonia Better Sweater");
  await editor(page).getByRole("button", { name: "Keep it" }).click();
  await expect(editor(page)).toBeHidden();
  await expect(wishes(page)).toHaveCount(4);

  await askToRemove(page, "Patagonia Better Sweater");
  await editor(page).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(editor(page)).toBeHidden();
  await expect(wishes(page)).toHaveCount(3);
  await expect(page.getByText("Patagonia Better Sweater")).toHaveCount(0);

  for (const title of ["Hydro Flask 40 oz", "AeroPress Go", "Sapiens"]) {
    await askToRemove(page, title);
    await editor(page).getByRole("button", { name: "Remove", exact: true }).click();
    await expect(editor(page)).toBeHidden();
  }
  await page.reload();
  await expect(page.getByRole("heading", { name: "Nothing on your list yet" })).toBeVisible();
});

test("invalid URL shows inline error", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Maya");
  await page.getByRole("button", { name: "Add a first wish" }).click();
  await fillWish(page, {
    url: "javascript:alert(document.cookie)",
    title: "Lamp",
    price: "-5",
  });
  await editor(page).getByRole("button", { name: "Add to my list" }).click();

  const url = editor(page).getByLabel("Product link");
  await expect(url).toHaveAttribute("aria-invalid", "true");
  await expect(url).toHaveAccessibleDescription("Paste a web link that starts with https://");
  await expect(url).toBeFocused();
  await expect(editor(page).getByLabel("Price")).toHaveAccessibleDescription(
    "Price can't be negative.",
  );
  await shoot(page, testInfo, "form-error");

  // Fixing it saves; nothing was saved before.
  await url.fill("https://www.ikea.com/us/en/p/tertial-work-lamp");
  await editor(page).getByLabel("Price").fill("19.99");
  await editor(page).getByRole("button", { name: "Add to my list" }).click();
  await expect(editor(page)).toBeHidden();
  await expect(wishes(page)).toHaveCount(1);
  await expect(wishes(page).first()).toContainText("$19.99");
});

/** Holds the next server action the page posts until `release()`; `held` settles once it's held. */
async function holdNextAction(page: Page) {
  let arrived!: () => void;
  const held = new Promise<void>((resolve) => (arrived = resolve));
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let used = false;
  await page.route(
    (url) => url.pathname === "/my-list",
    async (route) => {
      const request = route.request();
      if (used || request.method() !== "POST" || !(await request.headerValue("next-action"))) {
        return route.fallback();
      }
      used = true;
      arrived();
      await released;
      await route.continue();
    },
  );
  return { held, release };
}

/** Opens Add and types a draft that must outlive whatever finishes in the background. */
async function startDraft(page: Page) {
  await page.getByRole("button", { name: /^Add a( first)? wish$/ }).click();
  await expect(editor(page).getByRole("heading", { name: "Add a wish" })).toBeVisible();
  await editor(page).getByLabel("What is it?").fill("Second draft");
}

async function expectDraftKept(page: Page) {
  await expect(editor(page).getByRole("heading", { name: "Add a wish" })).toBeVisible();
  await expect(editor(page).getByLabel("What is it?")).toHaveValue("Second draft");
}

test("a slow add finishing doesn't close the next draft", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Priya");
  const save = await holdNextAction(page);
  await page.getByRole("button", { name: "Add a first wish" }).click();
  await fillWish(page, { url: "https://www.lego.com/en-us/product/10316", title: "First wish" });
  await editor(page).getByRole("button", { name: "Add to my list" }).click();
  await save.held;

  await editor(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor(page)).toBeHidden();
  await startDraft(page);

  save.release();
  await expect(wishes(page)).toHaveCount(1);
  await expect(wishes(page).first()).toContainText("First wish");
  await expectDraftKept(page);
});

test("leaving for Add from links mid-untie doesn't open the wish on Back", async ({
  page,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Imogen");
  await addWish(page, { url: "https://www.lego.com/en-us/product/10316", title: "Kept wish" });
  await expect(wishes(page)).toHaveCount(1);
  const importHeading = page.getByRole("heading", { level: 1, name: "Add wishes from links" });
  // Warm the import route, so the next visit lands inside the untie.
  await page.getByTestId("import-wishes").click();
  await expect(importHeading).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();

  const bundle = wishes(page).filter({ hasText: "Kept wish" }).locator("button.wrap");
  await bundle.click();
  await expect(wishes(page).first()).toHaveAttribute("data-state", "untying");
  await page.getByTestId("import-wishes").click();
  await expect(importHeading).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();

  // Long enough for an untie that resumed on Back to open its editor.
  await page.waitForTimeout(1_000);
  await expect(page.locator("dialog:modal")).toHaveCount(0);
  await expect(wishes(page).first()).toHaveAttribute("data-state", "tied");
});

test("Ctrl-clicking Add from links mid-untie opens a new tab and still opens the wish here", async ({
  page,
  context,
}, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Ines");
  await addWish(page, { url: "https://www.lego.com/en-us/product/10316", title: "Kept wish" });
  await expect(wishes(page)).toHaveCount(1);

  const bundle = wishes(page).filter({ hasText: "Kept wish" }).locator("button.wrap");
  await bundle.click();
  await expect(wishes(page).first()).toHaveAttribute("data-state", "untying");
  const opened = context.waitForEvent("page");
  await page.getByTestId("import-wishes").click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;

  await expect(editor(page).getByRole("heading", { name: "Edit wish" })).toBeVisible();
  await expect(editor(page).getByLabel("What is it?")).toHaveValue("Kept wish");
  await expect(wishes(page).first()).toHaveAttribute("data-state", "untied");
  await tab.close();
});

test("a slow remove finishing doesn't close the next draft", async ({ page }, testInfo) => {
  test.slow();
  await ownerOnMyList(page, testInfo, "Tomas");
  await addWish(page, { url: "https://www.lego.com/en-us/product/10316", title: "Old wish" });
  await expect(wishes(page)).toHaveCount(1);

  const removal = await holdNextAction(page);
  await askToRemove(page, "Old wish");
  await editor(page).getByRole("button", { name: "Remove", exact: true }).click();
  await removal.held;

  await editor(page).getByRole("button", { name: "Keep it" }).click();
  await expect(editor(page)).toBeHidden();
  await startDraft(page);

  removal.release();
  await expect(wishes(page)).toHaveCount(0);
  await expectDraftKept(page);
});
