import {
  expect as baseExpect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { chipOf, openToEdit } from "./bundles";
import { TEST_AUTH_URL } from "./servers";

// Top wishes (#53), as fake users of one family (test sign-in, next dev): the owner ticks "Top
// wish" in the editor, it survives a reload, and another member sees it first on the list, tagged.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const WISHES = [
  { title: "Hario V60 pour-over kit", url: "https://coffee.example/v60", price: "34" },
  { title: "Merino hiking socks", url: "https://socks.example/merino", price: "26" },
];

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signInHere(page: Page, email: string, name: string) {
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
}

/** Another person on the same device size, with their own cookies. */
async function newPerson(browser: Browser, testInfo: TestInfo) {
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
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ path: testInfo.outputPath(file), animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

function sheet(page: Page) {
  return page.getByRole("dialog");
}

function myWishes(page: Page) {
  return page.getByRole("list", { name: "My wishes" }).getByRole("listitem");
}

/** The bundles on a giver's pile, in order. */
function tiles(page: Page) {
  return page.locator("[data-wish] button.wrap");
}

async function openAnnsList(page: Page) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: /^Ann Whitfield/ })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Ann Whitfield", exact: true }),
  ).toBeVisible();
}

test("a top wish persists and shows first, tagged, to another member", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.slow();
  const run = runId(testInfo);
  await ann.goto("/");
  await signInHere(ann, `ann-${run}@example.test`, "Ann Whitfield");
  await ann.getByLabel("Family name").fill("Whitfield");
  await ann.getByRole("button", { name: "Create family" }).click();
  await expect(
    ann.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
  ).toBeVisible();

  await ann.goto("/my-list");
  for (const wish of WISHES) {
    await ann.getByTestId("add-wish").click();
    await sheet(ann).getByLabel("Product link").fill(wish.url);
    await sheet(ann).getByLabel("What is it?").fill(wish.title);
    await sheet(ann).getByLabel("Price").fill(wish.price);
    await expect(sheet(ann).getByRole("checkbox", { name: "Top wish" })).not.toBeChecked();
    await sheet(ann).getByRole("button", { name: "Add to my list" }).click();
    await expect(sheet(ann)).toBeHidden();
  }
  await expect(myWishes(ann)).toHaveText([/Hario V60/, /Merino hiking socks/]);

  // Ann flags the socks: they move to the top of her list with the tag.
  await openToEdit(ann, WISHES[1].title);
  await sheet(ann).getByRole("checkbox", { name: "Top wish" }).check();
  await sheet(ann).getByRole("button", { name: "Save changes" }).click();
  await expect(sheet(ann)).toBeHidden();
  await expect(myWishes(ann)).toHaveText([/^Merino hiking socks\s*\$26\s*Top wish$/, /^Hario V60/]);

  // It's stored, not just on screen: a fresh load shows it, and the edit form opens ticked.
  await ann.reload();
  await expect(myWishes(ann)).toHaveText([/^Merino hiking socks\s*\$26\s*Top wish$/, /^Hario V60/]);
  await openToEdit(ann, WISHES[1].title);
  await expect(sheet(ann).getByRole("checkbox", { name: "Top wish" })).toBeChecked();
  await shoot(ann, testInfo, "top-wish-editor");
  await sheet(ann).getByRole("button", { name: "Cancel" }).click();

  // Ben joins and sees the socks first, tagged on the tile and in the detail.
  await ann.goto("/settings");
  const link = await ann.getByLabel("Invite link").inputValue();
  const ben = await newPerson(browser, testInfo);
  try {
    await ben.goto(link);
    await signInHere(ben, `ben-${run}@example.test`, "Ben Okafor");
    await ben.getByRole("button", { name: "Join the family" }).click();
    // Exact: the invite page's "You're invited to the Whitfield family" also contains it.
    await expect(
      ben.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
    ).toBeVisible();

    await openAnnsList(ben);
    await expect(tiles(ben)).toHaveCount(2);
    await expect(tiles(ben).first()).toHaveAccessibleName(
      /^Merino hiking socks, \$26\. Top wish\./,
    );
    await expect(tiles(ben).nth(1)).toHaveAccessibleName(/^Hario V60/);
    await tiles(ben).first().click();
    const detail = sheet(ben);
    await expect(detail.getByRole("heading", { name: WISHES[1].title })).toBeVisible();
    await expect(detail.getByText("Top wish")).toBeVisible();
    await shoot(ben, testInfo, "top-wish-detail");
    // Claimed, the tag carries both chips.
    await detail.getByRole("button", { name: "I'll get this" }).click();
    await expect(detail.getByText("Claimed by you")).toBeVisible();
    await detail.getByRole("button", { name: "Close", exact: true }).click();
    await expect(detail).toBeHidden();
    await expect(tiles(ben).first()).toHaveAccessibleName(
      /^Merino hiking socks, \$26\. Top wish\. Yours\./,
    );
    await expect(chipOf(ben, WISHES[1].title)).toHaveText("Yours");
    await shoot(ben, testInfo, "top-wish-pile");

    // Ann clears it; Ben's next look has no tag and the original order.
    await ann.goto("/my-list");
    await openToEdit(ann, WISHES[1].title);
    await sheet(ann).getByRole("checkbox", { name: "Top wish" }).uncheck();
    await sheet(ann).getByRole("button", { name: "Save changes" }).click();
    await expect(sheet(ann)).toBeHidden();

    await openAnnsList(ben);
    await expect(tiles(ben).first()).toHaveAccessibleName(/^Hario V60/);
    await expect(tiles(ben).nth(1)).toHaveAccessibleName(/^Merino hiking socks, \$26\. Yours\./);
    await expect(ben.getByText("Top wish")).toHaveCount(0);
  } finally {
    await ben.context().close();
  }
});

// What a family member sees, not just DOM order (#57 review): the pile's grid must never place an
// ordinary wish ahead of a Top wish on screen. (Before #71 tile widths differed by price, which
// could leave gaps a dense grid would backfill; bundles are one size, and this still holds them to
// reading order at both 2 columns and desktop's auto-fill.)
const MIXED = [
  { title: "Hario V60 pour-over kit", priceCents: 34_00, priority: true },
  { title: "Wool throw quilt", priceCents: 120_00, priority: true },
  { title: "Cast-iron dutch oven", priceCents: 150_00, priority: true },
  { title: "Espresso grinder", priceCents: 180_00, priority: true },
  { title: "Weekend duffel bag", priceCents: 140_00, priority: true },
  { title: "Record player", priceCents: 210_00, priority: true },
  { title: "Merino hiking socks", priceCents: 26_00, priority: false },
  { title: "Trail headlamp", priceCents: 45_00, priority: false },
].map((wish, i) => ({ ...wish, url: `https://shop.example/${i}` }));

test("every top wish comes first in reading order on the pile, whatever its size", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.slow();
  const run = runId(testInfo);
  await ann.goto("/");
  await signInHere(ann, `ann-${run}@example.test`, "Ann Whitfield");
  await ann.getByLabel("Family name").fill("Whitfield");
  await ann.getByRole("button", { name: "Create family" }).click();
  await expect(
    ann.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
  ).toBeVisible();
  // Seeded out of order: two ordinary wishes are older than most of the top ones.
  const seeded = [MIXED[0], MIXED[1], MIXED[6], MIXED[2], MIXED[3], MIXED[7], MIXED[4], MIXED[5]];
  await ann.goto("/test/seed-list");
  await ann.getByLabel("Seed JSON").fill(JSON.stringify({ items: seeded }));
  await ann.getByRole("button", { name: "Seed" }).click();
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/`);
  await ann.goto("/settings");
  const link = await ann.getByLabel("Invite link").inputValue();

  const ben = await newPerson(browser, testInfo);
  try {
    await ben.goto(link);
    await signInHere(ben, `ben-${run}@example.test`, "Ben Okafor");
    await ben.getByRole("button", { name: "Join the family" }).click();
    await expect(
      ben.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
    ).toBeVisible();
    await openAnnsList(ben);
    await expect(tiles(ben)).toHaveCount(MIXED.length);
    await ben.evaluate(() => document.fonts.ready);

    // Each bundle's grid cell (its <li>), read top to bottom, then left to right.
    const cells = await ben.locator("[data-wish]").evaluateAll((lis) =>
      lis.map((li) => {
        const box = li.getBoundingClientRect();
        return {
          top: Math.round(box.top),
          left: Math.round(box.left),
          title: li.querySelector("h2")?.textContent ?? "",
          topWish: /Top wish/.test(li.textContent ?? ""),
        };
      }),
    );
    const reading = cells
      .toSorted((a, b) => a.top - b.top || a.left - b.left)
      .map((cell) => `${cell.topWish ? "Top wish: " : ""}${cell.title}`);
    const file = `top-wish-reading-order-${testInfo.project.name}.png`;
    const body = await ben.screenshot({
      path: testInfo.outputPath(file),
      fullPage: true,
      animations: "disabled",
    });
    await testInfo.attach(file, { body, contentType: "image/png" });
    expect(reading, `${testInfo.project.name} member page, in visual reading order`).toEqual(
      MIXED.map((wish) => `${wish.priority ? "Top wish: " : ""}${wish.title}`),
    );
  } finally {
    await ben.context().close();
  }
});
