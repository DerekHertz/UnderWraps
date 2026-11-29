import {
  expect as baseExpect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { expectRingsOnPanel } from "./focus-ring";
import { TEST_AUTH_URL } from "./servers";

// Two fake users (test sign-in, next dev) create, share and join a family. The dev server compiles
// each route on first visit, so waits are longer than the default.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const INVITE_URL = new RegExp(`^${TEST_AUTH_URL}/join/[A-Za-z0-9_-]{43}$`);

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Fills the test sign-in form on the sign-in page `page` is on. */
async function signInHere(page: Page, email: string, name: string) {
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
}

/** A second person on the same device size, in their own browser context (own cookies). */
async function secondPerson(browser: Browser, testInfo: TestInfo) {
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

/** Signs in as a new user, who lands on Create family, and creates `familyName`. */
async function createFamilyAs(page: Page, email: string, name: string, familyName: string) {
  await page.goto("/");
  await signInHere(page, email, name);
  await expect(page.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await page.getByLabel("Family name").fill(familyName);
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `The ${familyName} family` }),
  ).toBeVisible();
}

function members(page: Page) {
  return page.getByRole("list", { name: "Family members" }).getByRole("listitem");
}

test("user A creates family, copies invite; user B opens link, joins, and both see each other on family home", async ({
  page,
  context,
  browser,
}, testInfo) => {
  test.slow();
  const run = runId(testInfo);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  // A: sign in, land on Create family, create it.
  await page.goto("/");
  await signInHere(page, `ann-${run}@example.test`, "Ann Whitfield");
  await expect(page.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await shoot(page, testInfo, "create-family");
  await page.getByLabel("Family name").fill("Whitfield");
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
  ).toBeVisible();
  await expect(members(page)).toHaveText([/Ann Whitfield/]);

  // A: copy the invite link from family settings.
  await page.getByRole("link", { name: "Get invite link" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Family settings" })).toBeVisible();
  await page.getByRole("button", { name: "Copy invite link" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied. Paste it in the family chat.");
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(INVITE_URL);

  // B: open the link signed out, sign in, come back to the invite, join.
  const ben = await secondPerson(browser, testInfo);
  await ben.goto(link);
  await expect(ben).toHaveURL(/\/sign-in\?callbackUrl=%2Fjoin%2F/);
  await signInHere(ben, `ben-${run}@example.test`, "Ben Okafor");
  await expect(ben).toHaveURL(link);
  await expect(
    ben.getByRole("heading", { level: 1, name: "You're invited to the Whitfield family" }),
  ).toBeVisible();
  await shoot(ben, testInfo, "join");
  await ben.getByRole("button", { name: "Join the family" }).click();
  await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(
    ben.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
  ).toBeVisible();
  // Your own card comes first (#8).
  await expect(members(ben)).toHaveText([/Ben Okafor/, /Ann Whitfield/]);

  // Opening the link again as a member just goes home.
  await ben.goto(link);
  await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);

  // A sees B.
  await page.goto("/");
  await expect(members(page)).toHaveText([/Ann Whitfield/, /Ben Okafor/]);
  await ben.context().close();
});

test("revoked invite link shows invalid page", async ({ page, browser }, testInfo) => {
  test.slow();
  const run = runId(testInfo);
  await createFamilyAs(page, `cal-${run}@example.test`, "Cal Castillo", "Castillo");

  await page.goto("/settings");
  const field = page.getByLabel("Invite link");
  const oldLink = await field.inputValue();
  expect(oldLink).toMatch(INVITE_URL);
  await page.getByRole("button", { name: "Reset link" }).click();
  await expect(field).not.toHaveValue(oldLink);
  const newLink = await field.inputValue();
  expect(newLink).toMatch(INVITE_URL);

  const dee = await secondPerson(browser, testInfo);
  await dee.goto(oldLink);
  await signInHere(dee, `dee-${run}@example.test`, "Dee");
  await expect(dee).toHaveURL(oldLink);
  await expect(
    dee.getByRole("heading", { level: 1, name: "This invite link isn't valid anymore" }),
  ).toBeVisible();
  // Nothing about the family that issued it.
  await expect(dee.locator("body")).not.toContainText("Castillo");
  await expect(dee.getByRole("button", { name: /Join/ })).toHaveCount(0);
  await shoot(dee, testInfo, "invalid-invite");

  // The new link still works.
  await dee.goto(newLink);
  await expect(
    dee.getByRole("heading", { level: 1, name: "You're invited to the Castillo family" }),
  ).toBeVisible();
  await dee.context().close();
});

test("a long family name wraps in the hint and keeps Create family on screen", async ({
  page,
}, testInfo) => {
  test.slow();
  const run = runId(testInfo);
  const longName = "W".repeat(80); // the field's maxLength, one unbroken word
  await page.goto("/");
  await signInHere(page, `lou-${run}@example.test`, "Lou Long");
  await expect(page.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await page.getByLabel("Family name").fill(longName);
  await expect(page.getByText(`Everyone will see it as “the ${longName} family”.`)).toBeVisible();

  const button = await page.getByRole("button", { name: "Create family" }).boundingBox();
  expect(button!.x + button!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await shoot(page, testInfo, "create-family-long-name");
});

test("keyboard focus shows on Start your family's panel on the sky, light and dark", async ({
  page,
}, testInfo) => {
  test.slow();
  await page.goto("/");
  await signInHere(page, `kit-${runId(testInfo)}@example.test`, "Kit Keys");
  await expect(page.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  const create = page.getByRole("form", { name: "Create family" });
  await expectRingsOnPanel(page, create, [
    create.getByLabel("Family name"),
    create.getByRole("button", { name: "Create family" }),
  ]);
});

test("keyboard focus shows on the test sign-in panel on the sky, light and dark", async ({
  page,
}) => {
  await page.goto("/");
  const signIn = page.getByRole("form", { name: "Test sign-in" });
  await expectRingsOnPanel(page, signIn, [
    signIn.getByLabel("Test email"),
    signIn.getByLabel("Test name"),
    signIn.getByRole("button", { name: "Sign in as test user" }),
  ]);
});
