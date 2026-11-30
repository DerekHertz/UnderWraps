import {
  expect as baseExpect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { bundleOf, wishItem } from "./bundles";
import { openAs, personPage, seedFamily } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// Wishes without a link (#90): "Socks" needs no product link. The owner and a kid's manager each
// add one with only a title; a giver claims both, chips in on one and marks them bought. Nothing
// anywhere links to nowhere. Fake users of one family (test sign-in, next dev).
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const SOCKS = "Socks";

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ path: testInfo.outputPath(file), animations: "disabled" });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

/** Links to nowhere: an anchor with no href, or an empty one. */
function emptyAnchors(scope: Page | Locator) {
  return scope.locator("a:not([href]), a[href='']");
}

/** Adds "Socks" with no link from the open list's Add a wish sheet. */
async function addSocks(page: Page, testInfo: TestInfo, button: string, shot?: string) {
  await page.getByTestId("add-wish").click();
  const sheet = page.getByRole("dialog", { name: "Add a wish" });
  const link = sheet.getByLabel("Paste a product link");
  await expect(link).toHaveValue("");
  await expect(sheet.getByText("Paste a product link optional")).toBeVisible();
  await sheet.getByLabel("What is it?").fill(SOCKS);
  if (shot) await shoot(page, testInfo, shot);
  await sheet.getByRole("button", { name: button }).click();
  await expect(sheet).toBeHidden();
}

async function openGift(page: Page, title: string) {
  await bundleOf(page, title).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading", { name: title })).toBeVisible();
  return detail;
}

async function closeGift(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function openList(page: Page, name: string) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
}

test('"Socks" with no link: added by the owner and a kid\'s manager, claimed, chipped in on, bought', async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  const [annSeed, benSeed, calSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", kids: [{ name: "Maya" }] },
    { name: "Ben Okafor" },
    { name: "Cal Whitfield" },
  ]);

  // Ann adds Socks to her own list with only a title.
  await openAs(ann, annSeed, "/my-list");
  await addSocks(ann, testInfo, "Add to my list", "no-link-add-form");
  const mine = ann.getByRole("list", { name: "My wishes" }).getByRole("listitem");
  await expect(mine).toHaveCount(1);
  await expect(mine.first()).toContainText(SOCKS);
  await expect(emptyAnchors(ann)).toHaveCount(0);
  // It stays linkless when she opens it to edit.
  await bundleOf(ann, SOCKS).click();
  const edit = ann.getByRole("dialog", { name: "Edit wish" });
  await expect(edit.getByLabel("Product link")).toHaveValue("");
  await expect(edit.getByLabel("What is it?")).toHaveValue(SOCKS);
  await expect(emptyAnchors(ann)).toHaveCount(0);
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(edit).toBeHidden();

  // As Maya's manager, she adds Socks to Maya's list the same way.
  await ann.goto(`/members/${annSeed.kidIds[0]}/edit`);
  await expect(ann.getByRole("heading", { level: 1, name: "Maya's list" })).toBeVisible();
  await addSocks(ann, testInfo, "Add to Maya's list");
  const mayas = ann.getByRole("list", { name: "Maya's wishes" }).getByRole("listitem");
  await expect(mayas).toHaveCount(1);
  await expect(mayas.first()).toContainText(SOCKS);
  await expect(emptyAnchors(ann)).toHaveCount(0);

  const ben = await personPage(browser, testInfo, benSeed);
  const cal = await personPage(browser, testInfo, calSeed);
  try {
    // Ben opens Ann's Socks: no shop link, nothing empty, and he can claim it and open it to chip-in.
    await openList(ben, "Ann Whitfield");
    await expect(wishItem(ben, SOCKS)).toHaveAttribute("data-form", "open");
    const detail = await openGift(ben, SOCKS);
    await expect(detail.getByRole("link")).toHaveCount(0);
    await expect(emptyAnchors(ben)).toHaveCount(0);
    await shoot(ben, testInfo, "no-link-giver-wish");
    await detail.getByRole("button", { name: "I'll get this" }).click();
    await expect(detail.getByText("Claimed by you")).toBeVisible();
    await detail.getByRole("button", { name: "Open to chip-in" }).click();
    await expect(detail.getByText("Group gift · 1 in")).toBeVisible();
    await closeGift(ben);

    // Cal chips in.
    await openList(cal, "Ann Whitfield");
    const joining = await openGift(cal, SOCKS);
    await joining.getByRole("button", { name: "Chip in" }).click();
    await expect(joining.getByText("Group gift · 2 in · you're in")).toBeVisible();
    await expect(emptyAnchors(cal)).toHaveCount(0);
    await closeGift(cal);

    // Ben marks it bought, and claims Maya's Socks and marks that bought too.
    await ben.reload();
    const buying = await openGift(ben, SOCKS);
    await buying.getByRole("button", { name: "Mark bought" }).click();
    await expect(buying.getByText("Bought by you")).toBeVisible();
    await closeGift(ben);
    await openList(ben, "Maya");
    const mayaSocks = await openGift(ben, SOCKS);
    await expect(mayaSocks.getByRole("link")).toHaveCount(0);
    await mayaSocks.getByRole("button", { name: "I'll get this" }).click();
    await expect(mayaSocks.getByText("Claimed by you")).toBeVisible();
    await mayaSocks.getByRole("button", { name: "Mark bought" }).click();
    await expect(mayaSocks.getByText("Bought by you")).toBeVisible();
    await closeGift(ben);

    // Ben's shopping list names both, neither as a link.
    await ben.goto("/shopping");
    await expect(ben.getByRole("heading", { level: 1, name: "My shopping list" })).toBeVisible();
    for (const person of ["Ann Whitfield", "Maya"]) {
      const row = ben
        .getByRole("list", { name: `Gifts for ${person}` })
        .getByRole("listitem")
        .filter({ hasText: SOCKS });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("link")).toHaveCount(0);
    }
    await expect(emptyAnchors(ben)).toHaveCount(0);
    await shoot(ben, testInfo, "no-link-shopping");

    // Ann sees her Socks open, as always: nothing of the claim, the group or the purchase.
    await ann.goto("/my-list");
    await expect(wishItem(ann, SOCKS)).toHaveAttribute("data-form", "open");
    await expect(ann.getByText(/bought|chip|group gift|getting it/i)).toHaveCount(0);
  } finally {
    await ben.context().close();
    await cal.context().close();
  }
});
