import { expect, test } from "@playwright/test";
import { APP_NAME } from "../src/config/app";
import { TEST_AUTH_URL } from "./servers";

test("signed-out user visiting / is redirected to /sign-in", async ({ page }, testInfo) => {
  // The production build: the real guard, with no test sign-in on offer.
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { level: 1, name: APP_NAME, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Test sign-in" })).toHaveCount(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);

  await page.evaluate(() => document.fonts.ready);
  const file = `sign-in-${testInfo.project.name}.png`;
  const body = await page.screenshot({ path: testInfo.outputPath(file), animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
});

test("signed-out invite visitor is asked to sign in, keeping the invite", async ({ page }) => {
  await page.goto("/join/review-invitation");
  await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Fjoin%2Freview-invitation$/);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  // The server-rendered form is all there is: it must already carry the invite, never "/".
  test("Google form keeps the invitation", async ({ page }) => {
    await page.goto("/join/review-invitation");
    await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Fjoin%2Freview-invitation$/);
    const button = page.getByRole("button", { name: "Continue with Google" });
    await expect(button).toBeVisible();
    const callback = await button.evaluate(
      (el: HTMLButtonElement) => el.form && new FormData(el.form).get("callbackUrl"),
    );
    expect(callback).toBe("/join/review-invitation");
  });
});

test.describe("with test sign-in (next dev, AUTH_TEST_MODE=1)", () => {
  test.use({ baseURL: TEST_AUTH_URL });

  test("test user can sign in and sign out", async ({ page }, testInfo) => {
    const email = `ruth-${testInfo.project.name}-${Date.now()}@example.test`;

    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);

    const form = page.getByRole("form", { name: "Test sign-in" });
    await form.getByLabel("Test email").fill(email);
    await form.getByLabel("Test name").fill("Grandma Ruth");
    await form.getByRole("button", { name: "Sign in as test user" }).click();

    await expect(page).toHaveURL(`${TEST_AUTH_URL}/`);
    await expect(page.getByRole("img", { name: "Signed in as Grandma Ruth" })).toBeVisible();

    // Signed in, /sign-in sends you home instead of asking again.
    await page.goto("/sign-in");
    await expect(page).toHaveURL(`${TEST_AUTH_URL}/`);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);

    // The session is gone, not just hidden: / redirects again.
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  });

  test("invite visitor signs in and comes back to the invite", async ({ page }, testInfo) => {
    await page.goto("/join/abc123");
    await expect(page).toHaveURL(/\/sign-in\?callbackUrl=%2Fjoin%2Fabc123$/);

    const form = page.getByRole("form", { name: "Test sign-in" });
    await form
      .getByLabel("Test email")
      .fill(`ann-${testInfo.project.name}-${Date.now()}@example.test`);
    await form.getByRole("button", { name: "Sign in as test user" }).click();

    await expect(page).toHaveURL(`${TEST_AUTH_URL}/join/abc123`);
    // abc123 was never issued, so the invite page says so (e2e/family.spec.ts covers real links).
    await expect(
      page.getByRole("heading", { level: 1, name: "This invite link isn't valid anymore" }),
    ).toBeVisible();
  });
});
