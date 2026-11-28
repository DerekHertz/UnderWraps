import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";
import { expectNotFoundPage } from "./not-found";
import { PORT, TEST_AUTH_URL } from "./servers";

// The app's own not-found page (#56) for an unknown address (production build) and a stale kid
// editor bookmark (test sign-in server). Denied member pages: e2e/family-home.spec.ts.
const expect = baseExpect.configure({ timeout: 20_000 });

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

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

test("an unknown address is a 404 with the app's not-found page and a link home", async ({
  page,
}, testInfo) => {
  // Signed out, the proxy sends anyone to sign-in first; a stale session cookie gets through.
  await page
    .context()
    .addCookies([
      { name: "authjs.session-token", value: "not-a-session", url: `http://localhost:${PORT}` },
    ]);
  const response = await page.goto("/no-such-page");
  expect(response!.status()).toBe(404);
  await expectNotFoundPage(page);
  await expect(page).toHaveTitle("Page not found · Under Wraps");
  await shoot(page, testInfo, "not-found");
});

test("a stale bookmark to a removed kid's editor is a real 404", async ({ page }, testInfo) => {
  test.slow();
  const run = runId(testInfo);
  await page.goto(`${TEST_AUTH_URL}/`);
  const signIn = page.getByRole("form", { name: "Test sign-in" });
  await signIn.getByLabel("Test email").fill(`kit-${run}@example.test`);
  await signIn.getByLabel("Test name").fill("Kit");
  await signIn.getByRole("button", { name: "Sign in as test user" }).click();
  await page.getByLabel("Family name").fill("Bookmark");
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "The Bookmark family", exact: true }),
  ).toBeVisible();
  await page.goto(`${TEST_AUTH_URL}/kids`);
  await page.getByLabel("Kid's name").fill("Robin");
  await page.getByRole("button", { name: "Add kid" }).click();
  await page.getByRole("link", { name: "Edit Robin's list" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Robin's list" })).toBeVisible();
  const editor = page.url();
  expect(editor).toMatch(/\/members\/[0-9a-f-]{36}\/edit$/);
  expect((await page.goto(editor))!.status()).toBe(200);

  await page.goto(`${TEST_AUTH_URL}/kids`);
  await page.getByRole("button", { name: "Remove Robin" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Robin" })).toBeHidden();

  // The bookmark: a 404 status, decided before the page starts streaming, and no editor.
  const stale = await page.goto(editor);
  expect(stale!.status()).toBe(404);
  await expectNotFoundPage(page);
  await expect(page.getByRole("heading", { name: "Robin's list" })).toHaveCount(0);
  // A malformed id is a 404 too.
  const malformed = editor.replace(/\/members\/[^/]+\/edit$/, "/members/not-an-id/edit");
  expect((await page.goto(malformed))!.status()).toBe(404);
  await expectNotFoundPage(page);
});
