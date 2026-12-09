import { expect as baseExpect, test, type Page, type TestInfo } from "@playwright/test";
import { openToEdit } from "./bundles";
import { recordResponses } from "./responses";
import { personPage, seedFamily, signInAs, type Wish } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// DER-90: a gift bought off someone's list. The rest of the family sees it on that person's list;
// the person it is for never does, in any page, navigation or action response their browser gets.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const ANN_WISHES: Wish[] = [
  { title: "Hario V60 pour-over kit", url: "https://coffee.example/v60", priceCents: 34_00 },
  { title: "Merino hiking socks", url: "https://socks.example/merino", priceCents: 26_00 },
];
const GIFT = {
  title: "Copper bird feeder",
  url: "https://garden.example/copper-feeder",
  note: "Wrapped, in the hall cupboard",
};
// Anything a page or payload could use to name the section or the entry.
const HINTS = [GIFT.title, GIFT.url, GIFT.note, "garden.example", "Also bought", "not on the list"];

/** Opens `name`'s list from the family home; returns their member id. */
async function openList(page: Page, name: string) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  return page.url().slice(page.url().lastIndexOf("/") + 1);
}

/** What the signed-in page says, as text: a count or a section that changes shows here. */
async function mainText(page: Page, path: string, heading: string | RegExp) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  return page.locator("main:visible").innerText();
}

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({
    path: testInfo.outputPath(file),
    animations: "disabled",
    fullPage: true,
  });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

test("a gift off the list is seen by the family, never by its recipient", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const [annSeed, benSeed, calSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", items: ANN_WISHES },
    { name: "Ben Okafor" },
    { name: "Cal Whitfield" },
  ]);
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);
  const cal = await personPage(browser, testInfo, calSeed);

  const homeBefore = await mainText(ann, "/", / family$/);
  const listBefore = await mainText(ann, "/my-list", "My list");

  // Ben records it from Ann's list.
  const annId = await openList(ben, "Ann Whitfield");
  const section = ben.locator("[data-off-list]");
  await expect(
    section.getByRole("heading", { name: "Also bought, not on the list" }),
  ).toBeVisible();
  await section.getByRole("button", { name: "I bought something that isn’t on the list" }).click();
  const sheet = ben.getByRole("dialog", { name: "Something for Ann" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("What did you get?").fill(GIFT.title);
  await sheet.getByLabel(/^Link/).fill(GIFT.url);
  await sheet.getByLabel(/^Note/).fill(GIFT.note);
  await shoot(ben, testInfo, "off-list-form");
  await sheet.getByRole("button", { name: "Add gift" }).click();
  await expect(sheet).toBeHidden();
  const benEntry = ben.locator("[data-off-list-gift]");
  await expect(benEntry).toHaveCount(1);
  await expect(benEntry.getByRole("link", { name: GIFT.title })).toBeVisible();
  await expect(benEntry.getByText("Bought by you")).toBeVisible();
  await expect(benEntry.getByRole("button", { name: `Edit ${GIFT.title}` })).toBeVisible();

  // Cal sees it, and whose it is, but cannot edit it.
  await openList(cal, "Ann Whitfield");
  const calList = cal.getByRole("list", { name: "Also bought for Ann Whitfield" });
  await expect(calList.getByRole("listitem")).toHaveCount(1);
  await expect(calList.getByRole("link", { name: GIFT.title })).toBeVisible();
  await expect(calList.getByText(/^Ben\b.* bought it$/)).toBeVisible();
  await expect(calList.getByText(GIFT.note)).toBeVisible();
  await expect(calList.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
  await cal.locator("[data-off-list]").scrollIntoViewIfNeeded();
  await shoot(cal, testInfo, "off-list-other-member");

  // Ann: every page, navigation and action response, from here on.
  const responses = recordResponses(ann);
  expect(await mainText(ann, "/", / family$/)).toBe(homeBefore);
  expect(await mainText(ann, "/my-list", "My list")).toBe(listBefore);
  await ann.goto(`/members/${annId}`);
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await ann.goto("/");
  await ann
    .getByRole("link", { name: /My list/ })
    .first()
    .click();
  await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
  expect(await ann.locator("main:visible").innerText()).toBe(listBefore);
  await expect(ann.locator("[data-off-list], [data-off-list-gift]")).toHaveCount(0);
  await shoot(ann, testInfo, "off-list-recipient");
  const source = await ann.content();
  // A server action on her list re-renders the page into its response.
  const edit = await openToEdit(ann, ANN_WISHES[1].title);
  await edit.getByLabel("Price").fill("27");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(ann.getByText("$27")).toBeVisible();

  const all = await responses();
  const kinds = new Set(all.map((r) => `${r.method} ${r.kind}`));
  expect([...kinds]).toEqual(expect.arrayContaining(["GET html", "GET rsc", "POST rsc"]));
  for (const r of [...all, { method: "DOM", kind: "html", url: ann.url(), body: source }]) {
    const where = `${r.method} ${r.kind} ${r.url}`;
    for (const hint of HINTS) expect(r.body, where).not.toContain(hint);
    expect(r.body.match(/.{0,60}off.?list.{0,60}/gi) ?? [], where).toEqual([]);
  }

  // Still there for everyone else.
  await cal.reload();
  await expect(calList.getByRole("listitem")).toHaveCount(1);
  await ben.context().close();
  await cal.context().close();
});
