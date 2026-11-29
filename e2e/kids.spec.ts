import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";
import { TEST_AUTH_URL } from "./servers";

// Kid profiles, signed in with the test-only sign-in on `next dev` (e2e/servers.ts). The dev server
// compiles each route on first visit, so waits are longer than the default.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A new fake parent with a family, on the empty Kids screen, reached from the family home. */
async function parentOnKids(page: Page, testInfo: TestInfo, name: string) {
  const run = runId(testInfo);
  await page.goto("/");
  const signIn = page.getByRole("form", { name: "Test sign-in" });
  await signIn.getByLabel("Test email").fill(`${name.toLowerCase()}-${run}@example.test`);
  await signIn.getByLabel("Test name").fill(name);
  await signIn.getByRole("button", { name: "Sign in as test user" }).click();
  await page.getByLabel("Family name").fill(`${name} test`);
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `The ${name} test family` }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Add a kid" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kids I manage" })).toBeVisible();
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

function kidRows(page: Page) {
  return page.getByRole("list", { name: "Kids I manage" }).getByRole("listitem");
}

async function addKid(page: Page, name: string) {
  await page.getByLabel("Kid's name").fill(name);
  await page.getByRole("button", { name: "Add kid" }).click();
  await expect(kidRows(page).filter({ hasText: name })).toBeVisible();
}

test("parent adds kid, adds an item to kid's list, kid appears on family home with badge", async ({
  page,
}, testInfo) => {
  test.slow();
  await parentOnKids(page, testInfo, "Dana");
  await expect(page.getByRole("heading", { name: "No kids yet" })).toBeVisible();

  // A blank name says why and adds nobody.
  await page.getByRole("button", { name: "Add kid" }).click();
  await expect(page.getByLabel("Kid's name")).toHaveAccessibleDescription("Give them a name.");

  await addKid(page, "Robin");
  await addKid(page, "Theo");
  await expect(kidRows(page)).toHaveCount(2);
  await expect(page.getByLabel("Kid's name")).toHaveValue("");

  // Robin's list opens in the same editor as My list.
  await kidRows(page)
    .filter({ hasText: "Robin" })
    .getByRole("link", { name: "Edit Robin's list" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Robin's list" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nothing on Robin's list yet" })).toBeVisible();
  await page.getByRole("button", { name: "Add a first wish" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Product link").fill("https://www.lego.com/en-us/product/10329");
  await sheet.getByLabel("What is it?").fill("LEGO Tiny Plants");
  await sheet.getByLabel("Price").fill("49.99");
  await sheet.getByRole("button", { name: "Add to Robin's list" }).click();
  await expect(sheet).toBeHidden();
  const wishes = page.getByRole("list", { name: "Robin's wishes" }).getByRole("listitem");
  await expect(wishes).toHaveCount(1);
  await expect(wishes.first()).toContainText("LEGO Tiny Plants");
  await expect(wishes.first()).toContainText("$49.99");

  // It's Robin's, not Dana's.
  await page.goto("/my-list");
  await expect(page.getByRole("heading", { name: "Nothing on your list yet" })).toBeVisible();

  await page.goto("/kids");
  await expect(kidRows(page).filter({ hasText: "Robin" })).toContainText("1 wish");
  await shoot(page, testInfo, "kids");

  // Robin is on the family home among the kids, and the section says who manages them.
  await page.goto("/");
  const robin = page
    .getByRole("list", { name: "Family members: kids" })
    .getByRole("listitem")
    .filter({ hasText: "Robin" });
  await expect(robin).toContainText("1 wish · 1 still open");
  await expect(page.getByRole("heading", { level: 2, name: /^Kids/ })).toContainText(
    "you manage Robin and Theo's lists",
  );
  await shoot(page, testInfo, "home-with-kid");
  // Once they manage a kid, the way back to the Kids screen says so.
  await page.getByRole("link", { name: "Kids I manage" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kids I manage" })).toBeVisible();
});

test("a lone kid's row on the family home shows its keyboard focus at 375px", async ({
  page,
}, testInfo) => {
  test.slow();
  await page.setViewportSize({ width: 375, height: 812 });
  await parentOnKids(page, testInfo, "Lee");
  await addKid(page, "Juno");
  await page.goto("/");
  // One row, so the panel's rounded clip is tight around it on every side.
  const panel = page.getByRole("list", { name: "Family members: kids" });
  await expect(panel.getByRole("listitem")).toHaveCount(1);
  const juno = panel.getByRole("link", { name: /Juno/ });
  await page.evaluate(() => document.fonts.ready);
  // Mid-screen, clear of the tab bar, so focusing it doesn't scroll and only the ring can differ.
  await panel.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const scrollY = await page.evaluate(() => window.scrollY);
  const before = await panel.screenshot({ animations: "disabled" });

  // Reach it the way a keyboard user does.
  for (let i = 0; i < 40; i++) {
    if (await juno.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(juno).toBeFocused();
  expect(await juno.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  const after = await panel.screenshot({
    animations: "disabled",
    path: testInfo.outputPath(`lone-kid-focus-${testInfo.project.name}.png`),
  });
  expect(after.equals(before), "the focus ring shows inside the panel").toBe(false);
});

test("rename a kid, then remove them after a confirm", async ({ page }, testInfo) => {
  test.slow();
  await parentOnKids(page, testInfo, "Sam");
  await addKid(page, "Robbie");

  await page.getByRole("button", { name: "Rename Robbie" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Rename Robbie" })).toBeVisible();
  await sheet.getByLabel("Name").fill("Robin");
  await sheet.getByRole("button", { name: "Save name" }).click();
  await expect(sheet).toBeHidden();
  await expect(kidRows(page)).toHaveCount(1);
  await expect(kidRows(page).first()).toContainText("Robin");
  await expect(page.getByRole("link", { name: "Edit Robin's list" })).toBeVisible();

  // Remove asks first; keeping changes nothing.
  await page.getByRole("button", { name: "Remove Robin" }).click();
  await expect(sheet.getByRole("heading", { name: "Remove Robin?" })).toBeVisible();
  await expect(sheet).toContainText("can't be undone");
  await shoot(page, testInfo, "kids-remove-confirm");
  await sheet.getByRole("button", { name: "Keep Robin" }).click();
  await expect(sheet).toBeHidden();
  await expect(kidRows(page)).toHaveCount(1);

  await page.getByRole("button", { name: "Remove Robin" }).click();
  await sheet.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("heading", { name: "No kids yet" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No kids yet" })).toBeVisible();
});

/** True when two boxes share any area. */
function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * At `width`, the page is no wider than the screen, and each named kid's actions sit clear of
 * their name and fit on screen. Soft, so one run reports every width and row that goes wrong.
 */
async function expectRowsClear(page: Page, names: string[], width: number) {
  await page.setViewportSize({ width, height: 900 });
  expect
    .soft(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `page width at ${width}px`,
    )
    .toBe(width);
  for (const name of names) {
    const row = kidRows(page).filter({ hasText: name });
    // Their name and the "Kid · No wishes yet" line under it.
    const label = [
      await row.getByText(name, { exact: true }).boundingBox(),
      await row.getByText(/^Kid · /).boundingBox(),
    ];
    expect(label).not.toContain(null);
    for (const action of [
      row.getByRole("link", { name: `Edit ${name}'s list` }),
      row.getByRole("button", { name: `Rename ${name}` }),
      row.getByRole("button", { name: `Remove ${name}` }),
    ]) {
      const box = await action.boundingBox();
      expect(box).not.toBeNull();
      const what = `${name.slice(0, 12)}'s ${await action.textContent()}`;
      expect
        .soft(
          label.some((text) => overlaps(text!, box!)),
          `${what} covers the name at ${width}px`,
        )
        .toBe(false);
      expect.soft(box!.x + box!.width, `${what} fits at ${width}px`).toBeLessThanOrEqual(width);
    }
  }
}

const WIDTHS = [375, 900, 1100, 1440];

test("a kid's actions never cover their name, and a long name never widens the page", async ({
  page,
}, testInfo) => {
  test.slow();
  await parentOnKids(page, testInfo, "Ivy");
  await addKid(page, "Pip");
  await page.evaluate(() => document.fonts.ready);
  // Pip alone first: a long name in another row widens the whole panel, which would hide this.
  for (const width of WIDTHS) await expectRowsClear(page, ["Pip"], width);

  // KID_NAME_MAX characters with nowhere to break.
  const long = "Bartholomew".repeat(8).slice(0, 80);
  await addKid(page, long);
  for (const width of WIDTHS) await expectRowsClear(page, ["Pip", long], width);
});
