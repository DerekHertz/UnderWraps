import {
  expect as baseExpect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { expectRingsOnPanel } from "./focus-ring";
import { personPage, seedFamily, type Adult } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// Leaving a family and removing members (#50), with fake users on the test sign-in (`next dev`,
// e2e/servers.ts). Each person has their own browser context, so their own cookies. The dev server
// compiles each route on first visit, so waits are longer than the default.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A person on this project's device size, signed in through the test sign-in on a fresh context. */
async function person(browser: Browser, testInfo: TestInfo, name: string) {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: TEST_AUTH_URL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  const page = await context.newPage();
  await page.goto("/");
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(`${name.toLowerCase()}-${runId(testInfo)}@example.test`);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  return page;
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

/**
 * `names` in the `familyName` family, seeded straight in (e2e/seed.ts): the first created it, the
 * rest joined in order. One signed-in page each, on its own context.
 */
async function family(browser: Browser, testInfo: TestInfo, familyName: string, names: Adult[]) {
  const seeded = await seedFamily(testInfo, familyName, names);
  return Promise.all(seeded.map((adult) => personPage(browser, testInfo, adult)));
}

/** Cleo alone in the Park family, and its invite link from Family settings, for Dev to join by. */
async function cleosPark(browser: Browser, testInfo: TestInfo) {
  const [cleo] = await family(browser, testInfo, "Park", [{ name: "Cleo" }]);
  await cleo.goto("/settings");
  return { cleo, link: await cleo.getByLabel("Invite link").inputValue() };
}

async function join(page: Page, link: string, familyName: string) {
  await page.goto(link);
  await expect(
    page.getByRole("heading", { level: 1, name: `You're invited to the ${familyName} family` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Join the family" }).click();
  await expect(page).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(
    page.getByRole("heading", { level: 1, name: `The ${familyName} family`, exact: true }),
  ).toBeVisible();
}

function members(page: Page) {
  return page.getByRole("list", { name: "Family members" }).getByRole("listitem");
}

/**
 * Hold the response to the next server action posted to `path`: the server finishes it, but the
 * page gets it only after `release()`. `held` resolves once the server has answered.
 */
async function holdNextAction(page: Page, path: string) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let markHeld!: () => void;
  const held = new Promise<void>((resolve) => (markHeld = resolve));
  let taken = false;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (taken || route.request().method() !== "POST") return route.fallback();
      taken = true;
      const response = await route.fetch();
      markHeld();
      await released;
      await route.fulfill({ response });
    },
  );
  return { held, release };
}

async function openLeaveSheet(page: Page) {
  await page.goto("/account");
  await page.getByRole("button", { name: "Leave family" }).click();
  return page.getByRole("dialog");
}

/**
 * After the kept-family notice is dismissed, Account (reached by its header link, a client
 * navigation that can bring back a hidden page with its state) shows no family and no notice.
 */
async function expectAccountWithoutNotice(page: Page) {
  await page.getByRole("banner").getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(`${TEST_AUTH_URL}/account`);
  // The home page may still be in the document, hidden; read the one on screen.
  await expect(page.locator("main").filter({ visible: true })).toContainText("No family yet");
  await expect(page.getByRole("heading", { name: "You left the Park family" })).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** While `sheet` is busy, focus stays inside it: on arrival, and after Tab and Shift+Tab. */
async function expectFocusInside(page: Page, sheet: ReturnType<Page["getByRole"]>) {
  const inside = () => sheet.evaluate((d) => d.contains(document.activeElement));
  await expect.poll(inside).toBe(true);
  for (const key of ["Tab", "Shift+Tab", "Shift+Tab", "Tab"]) {
    await page.keyboard.press(key);
    expect(await inside(), `focus inside the dialog after ${key}`).toBe(true);
  }
}

test("leave from Account: your list goes and you land on the no-family home", async ({
  browser,
}, testInfo) => {
  test.slow();
  const [ann, ben] = await family(browser, testInfo, "Whitfield", [
    { name: "Ann" },
    { name: "Ben" },
  ]);
  await ann.goto("/");
  await expect(members(ann)).toHaveText([/Ann/, /Ben/]);

  const sheet = await openLeaveSheet(ben);
  await expect(sheet.getByRole("heading", { name: "Leave the Whitfield family?" })).toBeVisible();
  await shoot(ben, testInfo, "leave-confirm");
  // "Stay" closes it and changes nothing.
  await sheet.getByRole("button", { name: "Stay" }).click();
  await expect(sheet).toBeHidden();
  await expect(ben.getByRole("button", { name: "Leave family" })).toBeFocused();

  await ben.getByRole("button", { name: "Leave family" }).click();
  await sheet.getByRole("button", { name: "Leave family" }).click();
  await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(ben.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await shoot(ben, testInfo, "after-leave");

  await ann.reload();
  await expect(members(ann)).toHaveText([/Ann/]);
  await ann.context().close();
  await ben.context().close();
});

test("a sole kid manager's leave is blocked and names the kids", async ({ browser }, testInfo) => {
  test.slow();
  const [ann, ben] = await family(browser, testInfo, "Castillo", [
    { name: "Ann" },
    { name: "Ben", kids: [{ name: "Robin" }, { name: "Theo" }] },
  ]);

  const sheet = await openLeaveSheet(ben);
  await expect(sheet.getByRole("heading", { name: "You can't leave yet" })).toBeVisible();
  await expect(
    sheet.getByRole("list", { name: "Kids only you manage" }).getByRole("listitem"),
  ).toHaveText(["Robin", "Theo"]);
  await expect(sheet.getByRole("button", { name: /Leave/ })).toHaveCount(0);
  await shoot(ben, testInfo, "leave-blocked");
  await sheet.getByRole("link", { name: "Go to Kids I manage" }).click();
  await expect(ben.getByRole("heading", { level: 1, name: "Kids I manage" })).toBeVisible();
  await ann.context().close();
  await ben.context().close();
});

test("the last adult deletes the family only after typing its name", async ({
  browser,
}, testInfo) => {
  test.slow();
  const [cleo] = await family(browser, testInfo, "Okafor", [{ name: "Cleo" }]);

  const sheet = await openLeaveSheet(cleo);
  await expect(sheet.getByRole("heading", { name: "Delete the Okafor family?" })).toBeVisible();
  const confirm = sheet.getByLabel("Type Okafor to confirm");
  await confirm.fill("Okafr");
  await sheet.getByRole("button", { name: "Leave and delete family" }).click();
  await expect(confirm).toHaveAccessibleDescription("That isn't the family's name.");
  await expect(confirm).toHaveValue("Okafr");
  await shoot(cleo, testInfo, "leave-last-adult");

  await confirm.fill("okafor");
  await sheet.getByRole("button", { name: "Leave and delete family" }).click();
  await expect(cleo).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(cleo.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await cleo.context().close();
});

test("the last adult's delete keeps the family when someone joined meanwhile, and says so", async ({
  browser,
}, testInfo) => {
  test.slow();
  const { cleo, link } = await cleosPark(browser, testInfo);

  // Cleo opens the sheet while she's the last adult...
  const sheet = await openLeaveSheet(cleo);
  await expect(sheet.getByRole("heading", { name: "Delete the Park family?" })).toBeVisible();
  // ...Dev joins before she confirms...
  const dev = await person(browser, testInfo, "Dev");
  await join(dev, link, "Park");
  // ...so her confirmed delete is a plain leave, and the sheet says the family is still there.
  await sheet.getByLabel("Type Park to confirm").fill("Park");
  await sheet.getByRole("button", { name: "Leave and delete family" }).click();
  await expect(sheet.getByRole("heading", { name: "You left the Park family" })).toBeVisible();
  await expect(sheet.getByRole("status")).toHaveText(
    "Someone joined while you were deciding, so the family wasn't deleted. It's still there for them.",
  );
  await shoot(cleo, testInfo, "leave-family-kept");
  await sheet.getByRole("link", { name: "Done" }).click();
  await expect(cleo).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(cleo.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  // Done dismissed it for good: Account doesn't bring it back.
  await expectAccountWithoutNotice(cleo);

  await dev.reload();
  await expect(
    dev.getByRole("heading", { level: 1, name: "The Park family", exact: true }),
  ).toBeVisible();
  await expect(members(dev)).toHaveText([/Dev/]);
  await cleo.context().close();
  await dev.context().close();
});

test("Esc while the kept-family leave is in flight still ends on its outcome, not the old family", async ({
  browser,
}, testInfo) => {
  test.slow();
  const { cleo, link } = await cleosPark(browser, testInfo);
  const sheet = await openLeaveSheet(cleo);
  await expect(sheet.getByRole("heading", { name: "Delete the Park family?" })).toBeVisible();
  const dev = await person(browser, testInfo, "Dev");
  await join(dev, link, "Park");

  await sheet.getByLabel("Type Park to confirm").fill("Park");
  const action = await holdNextAction(cleo, "/account");
  await sheet.getByRole("button", { name: "Leave and delete family" }).click();
  // The server has left Cleo out of the family; she presses Esc before the page hears back.
  await action.held;
  await expectFocusInside(cleo, sheet);
  await dev.reload();
  await expect(members(dev)).toHaveText([/Dev/]);
  await cleo.keyboard.press("Escape");
  action.release();

  await expect(sheet.getByRole("heading", { name: "You left the Park family" })).toBeVisible();
  await expect(sheet.getByRole("status")).toHaveText(
    "Someone joined while you were deciding, so the family wasn't deleted. It's still there for them.",
  );
  // The page under the notice has caught up too: no membership that's gone, no Leave button.
  // (Behind the open sheet the page is inert, so read it as text.)
  const main = cleo.locator("main");
  await expect(main).toContainText("No family yet");
  await expect(main).not.toContainText("You're in the Park family");
  await expect(main.locator("button", { hasText: "Leave family" })).toHaveCount(0);
  await shoot(cleo, testInfo, "leave-kept-after-esc");
  // Closing it goes home, like Done, and for good.
  await cleo.keyboard.press("Escape");
  await expect(cleo).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(cleo.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await expectAccountWithoutNotice(cleo);
  await cleo.context().close();
  await dev.context().close();
});

test("a tap outside the kept-family notice closes it for good", async ({ browser }, testInfo) => {
  test.slow();
  const { cleo, link } = await cleosPark(browser, testInfo);
  const sheet = await openLeaveSheet(cleo);
  await expect(sheet.getByRole("heading", { name: "Delete the Park family?" })).toBeVisible();
  const dev = await person(browser, testInfo, "Dev");
  await join(dev, link, "Park");
  await sheet.getByLabel("Type Park to confirm").fill("Park");
  await sheet.getByRole("button", { name: "Leave and delete family" }).click();
  await expect(sheet.getByRole("heading", { name: "You left the Park family" })).toBeVisible();

  // The top-left corner is scrim on both the bottom sheet and the centred dialog.
  await cleo.mouse.click(8, 8);
  await expect(cleo).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(cleo.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await expectAccountWithoutNotice(cleo);
  await cleo.context().close();
  await dev.context().close();
});

test("Esc while a leave is in flight can't close the sheet, and the leave still lands", async ({
  browser,
}, testInfo) => {
  test.slow();
  const [ann, ben] = await family(browser, testInfo, "Quinn", [{ name: "Ann" }, { name: "Ben" }]);

  const sheet = await openLeaveSheet(ben);
  const action = await holdNextAction(ben, "/account");
  await sheet.getByRole("button", { name: "Leave family" }).click();
  await action.held;
  await ben.keyboard.press("Escape");
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("aria-busy", "true");
  await expect(sheet.getByRole("button", { name: "Stay" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "Leaving…" })).toBeDisabled();
  await expectFocusInside(ben, sheet);
  action.release();

  await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(ben.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  await ann.context().close();
  await ben.context().close();
});

test("Esc while a removal is in flight can't close the sheet, and the removal still lands", async ({
  browser,
}, testInfo) => {
  test.slow();
  const [ann, ben] = await family(browser, testInfo, "Ortiz", [{ name: "Ann" }, { name: "Ben" }]);

  await ann.goto("/");
  await members(ann).filter({ hasText: "Ben" }).getByRole("link").click();
  await expect(ann.getByRole("heading", { level: 1, name: "Ben", exact: true })).toBeVisible();
  await ann.getByRole("button", { name: "Remove from family" }).click();
  const sheet = ann.getByRole("dialog");
  const action = await holdNextAction(ann, new URL(ann.url()).pathname);
  await sheet.getByRole("button", { name: "Remove", exact: true }).click();
  await action.held;
  await ann.keyboard.press("Escape");
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("aria-busy", "true");
  await expect(sheet.getByRole("button", { name: "Keep Ben" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "Removing…" })).toBeDisabled();
  await expectFocusInside(ann, sheet);
  action.release();

  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(members(ann)).toHaveText([/Ann/]);
  await ann.context().close();
  await ben.context().close();
});

test("the creator removes a member from their page; others don't see Remove", async ({
  browser,
}, testInfo) => {
  test.slow();
  const [ann, ben, dev] = await family(browser, testInfo, "Nguyen", [
    { name: "Ann" },
    { name: "Ben" },
    { name: "Dev" },
  ]);

  // Ben isn't the creator: no Remove on Dev's page.
  await ben.goto("/");
  await members(ben).filter({ hasText: "Dev" }).getByRole("link").click();
  await expect(ben.getByRole("heading", { level: 1, name: "Dev", exact: true })).toBeVisible();
  await expect(ben.getByRole("button", { name: "Remove from family" })).toHaveCount(0);

  // Ann is.
  await ann.goto("/");
  await members(ann).filter({ hasText: "Ben" }).getByRole("link").click();
  await expect(ann.getByRole("heading", { level: 1, name: "Ben", exact: true })).toBeVisible();
  await ann.getByRole("button", { name: "Remove from family" }).click();
  const sheet = ann.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Remove Ben from the family?" })).toBeVisible();
  await shoot(ann, testInfo, "remove-confirm");
  // The sheet opens from the cloth band, but its own controls ring in berry on the light sheet.
  await expectRingsOnPanel(ann, sheet, [
    sheet.getByRole("button", { name: "Keep Ben" }),
    sheet.getByRole("button", { name: "Remove", exact: true }),
  ]);
  await sheet.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/`);
  await expect(members(ann)).toHaveText([/Ann/, /Dev/]);
  await shoot(ann, testInfo, "after-remove");

  // Ben is out: his family home is the start screen now.
  await ben.goto("/");
  await expect(ben.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
  for (const page of [ann, ben, dev]) await page.context().close();
});
