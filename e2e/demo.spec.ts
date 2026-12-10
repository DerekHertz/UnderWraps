import { expect, test, type Page } from "@playwright/test";

/*
 * The public demo (DER-107), signed out on the production build: a visitor claims one of Grandma
 * Marigold's wishes as Pip, then looks as Marigold, whose own list shows nothing of it. The whole
 * run sends no POST: no server action, no API write.
 */

/**
 * Every request the page makes that isn't the demo document or a static file: the private app's
 * routes (/, /sign-in), their RSC payloads and prefetches, and /api/*. A next/link on the demo
 * would show up here as a prefetch.
 */
function recordAppRequests(page: Page, baseURL: string): string[] {
  const origin = new URL(baseURL).origin;
  const seen: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    const own = url.origin === origin;
    const demoDocument =
      own &&
      url.pathname === "/demo" &&
      url.search === "" &&
      request.method() === "GET" &&
      request.resourceType() === "document";
    const staticFile =
      own &&
      request.method() === "GET" &&
      request.headers()["rsc"] === undefined &&
      url.search === "" &&
      (url.pathname.startsWith("/_next/static/") ||
        /^\/[^/]+\.(ico|png|svg|webmanifest|txt)$/.test(url.pathname));
    if (!demoDocument && !staticFile) seen.push(`${request.method()} ${request.url()}`);
  });
  return seen;
}

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}

test("a signed-out visitor claims a wish, and its owner's view keeps it secret", async ({
  page,
  context,
  baseURL,
}) => {
  expect(await context.cookies()).toEqual([]);
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") posts.push(`${request.method()} ${request.url()}`);
  });
  const appRequests = recordAppRequests(page, baseURL!);

  await page.goto("/demo");
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page).toHaveTitle("Demo · Under Wraps");
  await expect(page.getByText("Demo · made-up family")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Grandma Marigold");
  await noOverflow(page);

  // As Pip: untie the fox teapot and pick it.
  const pile = page.getByRole("list", { name: "Grandma Marigold's wishes" });
  await pile.getByRole("button", { name: /^Teapot shaped like a sleeping fox/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Teapot shaped like a sleeping fox" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "I'll get this" }).click();
  await expect(dialog.getByRole("button", { name: "Mark bought" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    pile.getByRole("button", { name: /^Teapot shaped like a sleeping fox.* Yours\./ }),
  ).toBeVisible();
  await expect(page.locator(".band-sub")).toContainText("you’re getting 1");

  // Look as Marigold: her own list, the teapot on it, and no sign of anyone's claim.
  await page
    .getByRole("group", { name: "Look as" })
    .getByRole("button", { name: "Marigold" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My list");
  const own = page.getByRole("list", { name: "Grandma Marigold's own wishes" });
  const teapot = own.getByRole("button", { name: /^Teapot shaped like a sleeping fox/ });
  await expect(teapot).toBeVisible();
  await expect(teapot).toHaveAccessibleName(/Open to edit\.$/);
  await expect(own.getByRole("listitem")).toHaveCount(4);
  const ownText = await own.innerText();
  for (const leak of [
    /Yours/i,
    /has it/i,
    /bought/i,
    /chipping/i,
    /Pip/,
    /Bramble/,
    /Clementine/,
  ]) {
    expect(ownText).not.toMatch(leak);
  }
  for (const name of await own
    .getByRole("button")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""))) {
    expect(name).not.toMatch(/Yours|has it|bought|chipping|Pip|Bramble|Clementine/i);
  }
  await expect(own.locator(".state-chip")).toHaveCount(0);
  await noOverflow(page);

  // Back to Pip: the shopping list has the teapot.
  await page
    .getByRole("group", { name: "Look as" })
    .getByRole("button", { name: "Pip (you)" })
    .click();
  await page
    .getByRole("group", { name: "Pip is looking at" })
    .getByRole("button", { name: "Shopping list" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My shopping list");
  await expect(page.getByRole("list", { name: "Gifts for Grandma Marigold" })).toContainText(
    "Teapot shaped like a sleeping fox",
  );
  await noOverflow(page);

  await expect(page.getByText("Under Wraps is invite-only.", { exact: false })).toBeVisible();
  // The header links to the app: pointing at them, as a visitor would before clicking, fetches
  // nothing (a next/link prefetches on view and on hover).
  await page.getByRole("link", { name: "Under Wraps" }).hover();
  await page.getByRole("link", { name: "Sign in" }).hover();
  await page.waitForLoadState("networkidle");
  expect(appRequests).toEqual([]);
  expect(posts).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});

test("the demo fits a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Grandma Marigold");
  await noOverflow(page);
  await page
    .getByRole("group", { name: "Look as" })
    .getByRole("button", { name: "Bramble" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My list");
  await noOverflow(page);
});

test("the demo starts over on reload", async ({ page }) => {
  await page.goto("/demo");
  const pile = page.getByRole("list", { name: "Grandma Marigold's wishes" });
  await pile.getByRole("button", { name: /^Extra-long wool socks/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "I'll get this" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Mark bought" })).toBeVisible();
  await page.reload();
  await expect(
    page
      .getByRole("list", { name: "Grandma Marigold's wishes" })
      .getByRole("button", { name: /^Extra-long wool socks/ }),
  ).toHaveAccessibleName(/ Open\. Untie to see details\.$/);
});

test("sign-in links to the demo", async ({ page }) => {
  await page.goto("/sign-in");
  // A full page load, not a client-side navigation: the sign-in page's session listeners stay
  // behind.
  const load = page.waitForRequest(
    (request) => request.isNavigationRequest() && new URL(request.url()).pathname === "/demo",
  );
  await page.getByRole("link", { name: /See how it works/ }).click();
  expect((await load).resourceType()).toBe("document");
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Grandma Marigold");
});
