import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";
import { TEST_AUTH_URL } from "./servers";

// The account page, signed in with the test-only sign-in on `next dev` (e2e/servers.ts). The dev
// server compiles each route on first visit, so waits are longer than the default.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signIn(page: Page, email: string, name: string) {
  await page.goto("/");
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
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

function myCard(page: Page) {
  return page.locator('[data-member="me"]');
}

test("header → Account shows email and name; a rename shows on the family home", async ({
  page,
}, testInfo) => {
  test.slow();
  const email = `june-${runId(testInfo)}@example.test`;
  await signIn(page, email, "Aunt June");
  await page.getByLabel("Family name").fill("Okafor");
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The Okafor family" })).toBeVisible();
  await expect(myCard(page)).toContainText("Aunt June");

  await page.getByRole("banner").getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(`${TEST_AUTH_URL}/account`);
  await expect(page.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText(`Signed in as ${email}`);
  await expect(main).toContainText("You're in the Okafor family.");
  const name = main.getByLabel("Your name in the family");
  await expect(name).toHaveValue("Aunt June");
  await expect(page.getByRole("banner").getByRole("link", { name: "Account" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // A blank name says why and keeps the old one.
  await name.fill("   ");
  await main.getByRole("button", { name: "Save name" }).click();
  await expect(name).toHaveAccessibleDescription("Add your name.");

  await name.fill("  June Okafor ");
  await main.getByRole("button", { name: "Save name" }).click();
  await expect(main.getByRole("status")).toHaveText("Saved.");
  await expect(name).toHaveValue("June Okafor");
  await shoot(page, testInfo, "account");

  // On the family home, and still after a full reload.
  await main.getByRole("link", { name: "Family" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The Okafor family" })).toBeVisible();
  await expect(myCard(page)).toContainText("June Okafor");
  await page.reload();
  await expect(myCard(page)).toContainText("June Okafor");
  await expect(myCard(page)).not.toContainText("Aunt June");
});

test("a long email and long unbroken names wrap inside their Account cards", async ({
  page,
}, testInfo) => {
  test.slow();
  // All valid and with nowhere to break: a 48-character local part, and family and display names
  // at their 80-character limit.
  const local = `long${runId(testInfo).replace(/[^a-z0-9]/gi, "")}`.padEnd(48, "x").slice(0, 48);
  const email = `${local}@example.test`;
  const familyName = "Okaforbennett".repeat(7).slice(0, 80);
  const displayName = "Junebug".repeat(12).slice(0, 80);
  await signIn(page, email, displayName);
  await page.getByLabel("Family name").fill(familyName);
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(myCard(page)).toContainText(displayName);

  await page.goto("/account");
  const main = page.getByRole("main");
  await expect(main).toContainText(`Signed in as ${email}`);
  await expect(main).toContainText(`You're in the ${familyName} family.`);
  await expect(main.getByLabel("Your name in the family")).toHaveValue(displayName);

  // The cards clip what overflows them, so the page itself never scrolls sideways: measure each card.
  const cards = main.locator("[data-account-card]");
  await expect(cards).toHaveCount(2);
  for (const card of await cards.all()) {
    const heading = await card.getByRole("heading", { level: 2 }).textContent();
    const { scrollWidth, clientWidth } = await card.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect.soft(scrollWidth, `"${heading}" card content width`).toBeLessThanOrEqual(clientWidth);
  }
  await shoot(page, testInfo, "account-long-values");
});

test("sign out from Account lands on sign-in and ends the session", async ({
  page,
  context,
}, testInfo) => {
  test.slow();
  await signIn(page, `ruth-${runId(testInfo)}@example.test`, "Grandma Ruth");
  await expect(page.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();

  // Before a family there's nothing to rename, and sign out is still there.
  await page.getByRole("banner").getByRole("link", { name: "Account" }).click();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "No family yet" })).toBeVisible();
  await expect(main.getByLabel("Your name in the family")).toHaveCount(0);

  const [session] = (await context.cookies()).filter((c) => c.name === "authjs.session-token");
  expect(session).toBeDefined();
  await main.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  // The session is gone from the database, not only the browser: its old cookie no longer works.
  await context.addCookies([session]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});
