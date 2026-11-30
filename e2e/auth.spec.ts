import { expect, test, type Page } from "@playwright/test";
import { APP_NAME } from "../src/config/app";
import { TEST_AUTH_URL } from "./servers";

/**
 * Sign-in's headings (#85): the pitch is the page's one h1, so a screen reader lands on what the
 * page is for; the wordmark above it is a lockup, shown but not a heading.
 */
async function expectSignInHeadings(page: Page) {
  const headings = page.getByRole("heading");
  await expect(headings).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Everyone’s wishes in one place. Who’s getting what stays under wraps.",
  );
  await expect(page.getByRole("main").getByText(APP_NAME, { exact: true })).toBeVisible();
}

test("signed-out user visiting / is redirected to /sign-in", async ({ page }, testInfo) => {
  // The production build: the real guard, with no test sign-in on offer.
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page).toHaveTitle("Sign in · Under Wraps");
  await expectSignInHeadings(page);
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
    await expect(page.getByRole("link", { name: "Account" })).toHaveAccessibleDescription(
      "Signed in as Grandma Ruth",
    );

    // Signed in, /sign-in sends you home instead of asking again.
    await page.goto("/sign-in");
    await expect(page).toHaveURL(`${TEST_AUTH_URL}/`);

    // Sign out lives on Account, one tap from every page.
    await page.getByRole("banner").getByRole("link", { name: "Account" }).click();
    await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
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
    // The invite records who signed in, so the app's other tabs drop the last viewer's pages (#97).
    // Sign-in recorded no one ("").
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem("underwraps:viewer")))
      .toMatch(/^[\w-]{22}$/);
  });
});

test.describe("one database per process (next dev, AUTH_TEST_MODE=1)", () => {
  test.use({ baseURL: TEST_AUTH_URL });

  // Pages and route handlers must share one PGlite instance: the session written when a page
  // signs the user in has to be readable by /api/auth/session, a route handler.
  test("/api/auth/session returns the user a page signed in", async ({ page }, testInfo) => {
    const email = `june-${testInfo.project.name}-${Date.now()}@example.test`;

    // Warm the route handlers' database first, as any page that fetches the session would.
    const before = await page.request.get("/api/auth/session");
    expect(await before.json()).toBeNull();

    await page.goto("/");
    const form = page.getByRole("form", { name: "Test sign-in" });
    await form.getByLabel("Test email").fill(email);
    await form.getByLabel("Test name").fill("Aunt June");
    await form.getByRole("button", { name: "Sign in as test user" }).click();
    await expect(page.getByRole("link", { name: "Account" })).toHaveAccessibleDescription(
      "Signed in as Aunt June",
    );

    const response = await page.request.get("/api/auth/session");
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ user: { email, name: "Aunt June" } });
  });

  // The reverse direction: a route handler (the Auth.js callback) writes the session, and a page
  // rendered afterwards, with the same cookie, has to read it.
  test("a page shows the user a route handler signed in", async ({ page }, testInfo) => {
    const email = `route-${testInfo.project.name}-${Date.now()}@example.test`;

    // Warm the pages' database first, as any page render would.
    await page.goto("/sign-in");
    await expect(page.getByRole("form", { name: "Test sign-in" })).toBeVisible();

    const csrf = await page.request.get("/api/auth/csrf");
    const { csrfToken } = (await csrf.json()) as { csrfToken: string };
    const callback = await page.request.post("/api/auth/callback/test-credentials", {
      form: { csrfToken, email, name: "Route Writer", callbackUrl: "/" },
    });
    expect(callback.ok()).toBe(true);

    const session = await page.request.get("/api/auth/session");
    expect(await session.json()).toMatchObject({ user: { email, name: "Route Writer" } });

    await page.goto("/");
    await expect(page.getByRole("link", { name: "Account" })).toHaveAccessibleDescription(
      "Signed in as Route Writer",
    );
  });
});
