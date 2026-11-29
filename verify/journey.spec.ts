import {
  expect as baseExpect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { FIXTURE_HOST, KITE, LAMP, MUG, startFixtureShop } from "../e2e/fixture-shop";
import { bundleOf, chipOf, openToEdit, wishItem, wrapSignals } from "../e2e/bundles";
import { recordResponses } from "../e2e/responses";
import { recorder } from "./steps";

// Every M1 and M2 flow, driven like a real user: Ann creates the Whitfield family, copies the invite, Ben
// joins, Ann adds a kid and wishes (one flagged as a top wish, #53), Ben browses (the top wish
// first, tagged), unwraps, claims and unclaims, Ann (the list's owner) must never receive a claim,
// Ann (Maya's manager) sees Ben's claim on Maya's list, and Ben renames himself on his account page
// and signs out from there. Leaving and removing (#50): Ann can't leave while she is Maya's only
// manager; Cleo joins and leaves, rejoins, and Ann (the family's creator) removes her.
// Link autofill (#51) fills a wish from a pretend shop on 127.0.0.1 (e2e/fixture-shop.ts). Ben
// imports links in bulk and reviews the drafts, and shares a link to /add (#59).
// Fake @example.test users only, through the test-only sign-in of a local `next dev`.
const expect = baseExpect.configure({ timeout: 20_000 });

/** `top`: Ann ticks "Top wish" for it. */
type Wish = { title: string; url: string; price: string; shown: string; top?: boolean };

const ANN_WISHES: Wish[] = [
  {
    title: "Hario V60 pour-over kit",
    url: "https://coffee.example/v60",
    price: "34",
    shown: "$34",
  },
  {
    title: "Merino hiking socks",
    url: "https://socks.example/merino",
    price: "26.50",
    shown: "$26.50",
  },
  {
    title: "Songbirds jigsaw puzzle",
    url: "https://puzzles.example/songbirds",
    price: "19",
    shown: "$19",
    top: true,
  },
];
const MAYA_WISHES: Wish[] = [
  { title: "LEGO treehouse", url: "https://toys.example/treehouse", price: "89", shown: "$89" },
  { title: "Watercolor paint set", url: "https://art.example/paints", price: "22", shown: "$22" },
];

async function signInHere(page: Page, email: string, name: string) {
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
}

/** Another person on the same device size, with their own cookies. */
async function newPerson(browser: Browser, testInfo: TestInfo) {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor, baseURL } =
    testInfo.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  return context.newPage();
}

function members(page: Page) {
  return page.getByRole("list", { name: "Family members" }).getByRole("listitem");
}

/** Opens `name`'s list from the family home. */
async function openList(page: Page, name: string) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
}

/** A wish on the pile (#71): its list item, holding the bundle, title, price and chip. */
function tile(page: Page, title: string) {
  return wishItem(page, title);
}

/** Unties `title` and returns the opened wish. */
async function openGift(page: Page, title: string) {
  await bundleOf(page, title).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading", { name: title })).toBeVisible();
  return detail;
}

/**
 * Each of the `count` picture boxes inside `scope` has loaded a real image: on a bundle or a pile,
 * its one; in the new-wish sheet, two (the picture field's and the preview bundle's).
 */
async function expectPicture(scope: Locator, count = 1) {
  const imgs = scope.locator("[data-product-image] img");
  await expect(imgs).toHaveCount(count);
  for (const img of await imgs.all()) {
    await expect(img).toBeVisible();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
}

async function closeGift(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

/** Adds `wish` through the editor sheet (My list, or a kid's list) the page is on. */
async function addWish(page: Page, wish: Wish, submit: string, listName: string) {
  // By test id, not copy: the empty list says "Add a first wish", a filled one "Add a wish".
  await page.getByTestId("add-wish").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Product link").fill(wish.url);
  await sheet.getByLabel("What is it?").fill(wish.title);
  await sheet.getByLabel("Price").fill(wish.price);
  if (wish.top) await sheet.getByRole("checkbox", { name: "Top wish" }).check();
  await sheet.getByRole("button", { name: submit }).click();
  await expect(sheet).toBeHidden();
  const card = page.getByRole("list", { name: listName }).getByRole("listitem");
  await expect(card.filter({ hasText: wish.title })).toContainText(wish.shown);
  if (wish.top) await expect(card.first()).toContainText(`${wish.title}${wish.shown}Top wish`);
  // Saved with its link: the bundle opens to edit with it.
  const edit = await openToEdit(page, wish.title);
  await expect(edit.getByLabel("Product link")).toHaveValue(wish.url);
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(edit).toBeHidden();
}

test("M1 user flow", async ({ page: ann, browser, context, baseURL }, testInfo) => {
  const { step, finish } = recorder(testInfo);
  const run = `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const ben = await newPerson(browser, testInfo);
  const cleo = await newPerson(browser, testInfo);
  const shop = await startFixtureShop();
  let invite = "";
  let claimId = "";

  try {
    await step("sign-in", "Ann signs in", ann, async () => {
      await ann.goto("/");
      await signInHere(ann, `ann-${run}@example.test`, "Ann Whitfield");
      await expect(ann.getByRole("heading", { level: 1, name: "Start your family" })).toBeVisible();
    });

    await step("create-family", "Ann creates the Whitfield family", ann, async () => {
      await ann.getByLabel("Family name").fill("Whitfield");
      await ann.getByRole("button", { name: "Create family" }).click();
      await expect(
        ann.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
      ).toBeVisible();
      await expect(members(ann)).toHaveText([/Ann Whitfield/]);
    });

    await step("copy-invite", "Ann copies the invite link", ann, async () => {
      await ann.getByRole("link", { name: "Get invite link" }).click();
      await expect(ann.getByRole("heading", { level: 1, name: "Family settings" })).toBeVisible();
      await ann.getByRole("button", { name: "Copy invite link" }).click();
      await expect(ann.getByRole("status")).toHaveText("Copied. Paste it in the family chat.");
      invite = await ann.evaluate(() => navigator.clipboard.readText());
      // Ben's browser will open this exact link: it must point at the server under test.
      const link = new URL(invite);
      expect(link.origin, "invite link origin").toBe(new URL(baseURL!).origin);
      expect(link.pathname).toMatch(/^\/join\/[A-Za-z0-9_-]{43}$/);
      expect(link.search + link.hash, "invite link carries only the token").toBe("");
    });

    await step("second-user-joins", "Ben opens the invite, signs in and joins", ben, async () => {
      await ben.goto(invite);
      await signInHere(ben, `ben-${run}@example.test`, "Ben Okafor");
      await expect(
        ben.getByRole("heading", { level: 1, name: "You're invited to the Whitfield family" }),
      ).toBeVisible();
      await ben.getByRole("button", { name: "Join the family" }).click();
      await expect(
        ben.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
      ).toBeVisible();
      await expect(members(ben)).toHaveText([/Ben Okafor/, /Ann Whitfield/]);
    });

    await step("add-kid", "Ann adds Maya, a kid she manages", ann, async () => {
      await ann.goto("/kids");
      await expect(ann.getByRole("heading", { level: 1, name: "Kids I manage" })).toBeVisible();
      await ann.getByLabel("Kid's name").fill("Maya");
      await ann.getByRole("button", { name: "Add kid" }).click();
      await expect(
        ann.getByRole("list", { name: "Kids I manage" }).getByRole("listitem"),
      ).toContainText("Maya");
    });

    await step("add-items", "Ann adds wishes with link and price", ann, async () => {
      await ann.goto("/my-list");
      await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
      for (const wish of ANN_WISHES) await addWish(ann, wish, "Add to my list", "My wishes");
    });

    await step("add-kid-items", "Ann adds wishes to Maya's list", ann, async () => {
      await ann.goto("/kids");
      await ann.getByRole("link", { name: "Edit Maya's list" }).click();
      await expect(ann.getByRole("heading", { level: 1, name: "Maya's list" })).toBeVisible();
      for (const wish of MAYA_WISHES)
        await addWish(ann, wish, "Add to Maya's list", "Maya's wishes");
    });

    await step(
      "autofill-link",
      "Ann pastes a product link and the editor fills in name, price and picture",
      ann,
      async () => {
        await ann.goto("/my-list");
        await ann.getByTestId("add-wish").click();
        const sheet = ann.getByRole("dialog");
        const link = `${shop.origin}/mug`;
        await ann.evaluate((value) => navigator.clipboard.writeText(value), link);
        await sheet.getByLabel("Product link").focus();
        await ann.keyboard.press("ControlOrMeta+V");
        await expect(sheet.getByRole("status")).toHaveText(
          `Found it on ${FIXTURE_HOST}. Fix anything that looks off.`,
        );
        await expect(sheet.getByLabel("What is it?")).toHaveValue(MUG.title);
        await expect(sheet.getByLabel("Price")).toHaveValue(MUG.price);
        await expect(sheet.getByLabel(/Picture link/)).toHaveValue(`${shop.origin}/mug.svg`);
        await expectPicture(sheet, 2);
      },
    );

    await step("picture-on-list", "Ann saves it; her card shows the picture", ann, async () => {
      const sheet = ann.getByRole("dialog");
      await sheet.getByRole("button", { name: "Add to my list" }).click();
      await expect(sheet).toBeHidden();
      const card = ann
        .getByRole("list", { name: "My wishes" })
        .getByRole("listitem")
        .filter({ hasText: MUG.title });
      await expect(card).toContainText(MUG.shown);
      await expectPicture(card);
    });

    await step("browse-member-list", "Ben browses Ann's list", ben, async () => {
      await openList(ben, "Ann Whitfield");
      await expect(ben.locator("[data-wish] button.wrap")).toHaveCount(ANN_WISHES.length + 1);
      for (const wish of ANN_WISHES) await expect(tile(ben, wish.title)).toBeVisible();
      // Ann's top wish comes first, tagged; the rest (the mug last) keep the order she added them in.
      const order = [...ANN_WISHES.filter((w) => w.top), ...ANN_WISHES.filter((w) => !w.top), MUG];
      await expect(ben.locator("[data-wish] h2")).toHaveText(order.map((w) => w.title));
      for (const wish of ANN_WISHES) {
        await expect(tile(ben, wish.title).getByText("Top wish")).toHaveCount(wish.top ? 1 : 0);
      }
      await expect(tile(ben, MUG.title).getByText("Top wish")).toHaveCount(0);
      await expectPicture(tile(ben, MUG.title));
    });

    await step("picture-in-detail", "Ben unwraps the mug and sees its picture", ben, async () => {
      const detail = await openGift(ben, MUG.title);
      await expect(detail).toContainText(MUG.shown);
      await expectPicture(detail);
    });

    const v60 = ANN_WISHES[0];
    await step("unwrap-tile", "Ben unwraps a tile", ben, async () => {
      // The mug's detail is still open from the step before.
      await closeGift(ben);
      const detail = await openGift(ben, v60.title);
      await expect(detail).toContainText(v60.shown);
      await expect(detail.getByText("Ann Whitfield will never see who picked it.")).toBeVisible();
    });

    await step("claim", "Ben claims it", ben, async () => {
      const detail = ben.getByRole("dialog");
      await detail.getByRole("button", { name: "I'll get this" }).click();
      await expect(detail.getByText("Claimed by you")).toBeVisible();
      await expect(detail.getByRole("button", { name: "Unclaim" })).toBeVisible();
      await closeGift(ben);
      await expect(chipOf(ben, v60.title)).toHaveText("Yours");
    });

    await step("mark-bought", "Ben marks it bought and opens it to chip-in", ben, async () => {
      const detail = await openGift(ben, v60.title);
      await detail.getByRole("button", { name: "Mark bought" }).click();
      await expect(detail.getByText("Bought by you")).toBeVisible();
      await detail.getByRole("button", { name: "Open to chip-in" }).click();
      await expect(detail.getByText("Group gift · 1 in")).toBeVisible();
      await closeGift(ben);
      await expect(tile(ben, v60.title)).toHaveAttribute("data-form", "bought");
      await expect(chipOf(ben, v60.title)).toHaveText("Yours · bought");
    });

    // The claim is live. Ann, whose wish it is, must not learn of it by any channel.
    await step(
      "owner-view-no-claims",
      "Ann's own list shows no claims, and none reach her browser",
      ann,
      async () => {
        // The claim's id, from Ben's side, so a leak that hides the name still gets caught.
        await ben.goto("/test/my-claims");
        const ids = ben.getByRole("list", { name: "My claim ids" }).getByRole("listitem");
        await expect(ids).toHaveCount(1);
        claimId = (await ids.allTextContents())[0];

        const responses = recordResponses(ann);
        // A full load of My list.
        await ann.goto("/my-list");
        await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
        // A client navigation (RSC fetch) to My list from the home card or header.
        await ann.goto("/");
        await ann
          .getByRole("link", { name: /My list/ })
          .first()
          .click();
        await expect(ann.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
        // A server action: the edit re-renders My list into the action's response.
        const sheet = await openToEdit(ann, ANN_WISHES[1].title);
        await sheet.getByLabel("Price").fill("27");
        await sheet.getByRole("button", { name: "Save changes" }).click();
        await expect(sheet).toBeHidden();
        await expect(ann.getByText("$27")).toBeVisible();
        await expect(ann.getByText(v60.title)).toBeVisible();
        await expect(ann.locator(".claim-tag")).toHaveCount(0);
        await expect(ann.locator("[data-wish]")).toHaveCount(ANN_WISHES.length + 1);
        await expect(wrapSignals(ann)).toHaveCount(0);
        await expect(ann.getByText(/getting it|Claimed|has it|Yours/)).toHaveCount(0);

        const all = await responses();
        // Ann's own list, however it was reached. The family home also came down and carries no
        // wishes, so only these responses count as evidence that the claimed wish was rendered.
        const ownList = all.filter((r) => new URL(r.url).pathname === "/my-list");
        const withWish = ownList
          .filter((r) => r.body.includes(v60.title))
          .map((r) => `${r.method} ${r.kind}`);
        expect(withWish, "owner-list responses that carried the claimed wish").toEqual(
          expect.arrayContaining(["GET html", "GET rsc", "POST rsc"]),
        );
        for (const r of all) {
          const where = `${r.method} ${r.kind} ${r.url}`;
          // The family home rightly names Ben as a member; Ann's own list never names a claimer.
          if (new URL(r.url).pathname === "/my-list") {
            expect(r.body, `${where} names the claimer`).not.toContain("Ben Okafor");
          }
          expect(r.body, `${where} carries the claim id`).not.toContain(claimId);
          expect(r.body.match(/.{0,80}claim.{0,80}/gi) ?? [], `${where} mentions a claim`).toEqual(
            [],
          );
          const groupOrBought = /.{0,80}(bought|chip.?in|group gift|contribut|organiz).{0,80}/gi;
          expect(
            r.body.match(groupOrBought) ?? [],
            `${where} mentions bought or a group gift`,
          ).toEqual([]);
        }
      },
      { blocking: false },
    );

    // The manager check below claims a different wish on a different list, so it runs either way.
    await step(
      "unclaim",
      "Ben unclaims it, confirming since it's bought",
      ben,
      async () => {
        await openList(ben, "Ann Whitfield");
        const detail = await openGift(ben, v60.title);
        await detail.getByRole("button", { name: "Unclaim" }).click();
        const ask = detail.getByRole("alertdialog", { name: "Unclaim this gift?" });
        await expect(ask).toContainText("It's marked bought.");
        await ask.getByRole("button", { name: "Yes, unclaim" }).click();
        await expect(detail.getByRole("button", { name: "I'll get this" })).toBeEnabled();
        await closeGift(ben);
        await expect(chipOf(ben, v60.title)).toHaveCount(0);
        await expect(tile(ben, v60.title)).toHaveAttribute("data-form", "open");
      },
      { blocking: false },
    );

    await step(
      "manager-sees-kid-claims",
      "Ann, Maya's manager, sees Ben's claim on Maya's list",
      ann,
      async () => {
        await openList(ben, "Maya");
        const detail = await openGift(ben, MAYA_WISHES[0].title);
        await detail.getByRole("button", { name: "I'll get this" }).click();
        await expect(detail.getByText("Claimed by you")).toBeVisible();
        await closeGift(ben);

        await openList(ann, "Maya");
        await expect(ann.getByText("Managed by you ·")).toBeVisible();
        await expect(chipOf(ann, MAYA_WISHES[0].title)).toHaveText("Ben has it");
        await expect(chipOf(ann, MAYA_WISHES[1].title)).toHaveCount(0);
      },
    );

    // Group gifts (#52): Ben opens the LEGO to chip-in and Ann, who manages Maya, joins him.
    await step(
      "chip-in",
      "Ben opens Maya's LEGO to chip-in; Ann chips in",
      ann,
      async () => {
        await openList(ben, "Maya");
        const organizer = await openGift(ben, MAYA_WISHES[0].title);
        await organizer.getByRole("button", { name: "Open to chip-in" }).click();
        await expect(organizer.getByText("Group gift · 1 in")).toBeVisible();
        await closeGift(ben);

        await ann.reload();
        await expect(tile(ann, MAYA_WISHES[0].title)).toHaveAttribute("data-form", "chip-in");
        await expect(chipOf(ann, MAYA_WISHES[0].title)).toHaveText("Ben · open to chip in");
        const detail = await openGift(ann, MAYA_WISHES[0].title);
        await detail.getByRole("button", { name: "Chip in" }).click();
        await expect(detail.getByText("Group gift · 2 in · you're in")).toBeVisible();
        await expect(
          detail.getByRole("list", { name: /^Group gift/ }).getByRole("listitem"),
        ).toHaveText(["Ben Okafor", "You"]);
      },
      { blocking: false },
    );

    await step(
      "shopping-list",
      "Ben's shopping list: a solo gift bought, the group gift not counted",
      ben,
      async () => {
        const paints = MAYA_WISHES[1].title;
        await openList(ben, "Maya");
        const detail = await openGift(ben, paints);
        await detail.getByRole("button", { name: "I'll get this" }).click();
        await expect(detail.getByText("Claimed by you")).toBeVisible();
        // The claimed gift's detail links to the shopping list.
        await detail.getByRole("link", { name: "My shopping list" }).click();
        await expect(
          ben.getByRole("heading", { level: 1, name: "My shopping list" }),
        ).toBeVisible();
        const forMaya = ben.getByRole("list", { name: "Gifts for Maya" }).getByRole("listitem");
        const paintsRow = forMaya.filter({ hasText: paints });
        await paintsRow.getByRole("button", { name: "Bought" }).click();
        await expect(paintsRow.getByRole("button", { name: "Bought" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        const totals = ben.getByRole("region", { name: "Totals" });
        await expect(totals).toContainText("You're getting 1 gift");
        await expect(totals).toContainText(
          `for 1 person · 1 bought · ${MAYA_WISHES[1].shown} spent`,
        );
        await expect(totals).toContainText("Plus 1 group gift");
        await expect(forMaya.filter({ hasText: MAYA_WISHES[0].title })).toContainText(
          "Group gift you organize · with Ann Whitfield",
        );
      },
      { blocking: false },
    );

    await step(
      "shopping-list-contributor",
      "Ann's shopping list, from Account: in on Ben's group gift",
      ann,
      async () => {
        await ann.goto("/account");
        await ann.getByRole("main").getByRole("link", { name: "My shopping list" }).click();
        await expect(ann.getByRole("region", { name: "Totals" })).toContainText(
          "You're in on 1 group gift",
        );
        const row = ann
          .getByRole("list", { name: "Gifts for Maya" })
          .getByRole("listitem")
          .filter({ hasText: MAYA_WISHES[0].title });
        await expect(row).toContainText("Group gift · Ben Okafor organizes · you're in");
        await expect(row.getByRole("button")).toHaveCount(0);
      },
      { blocking: false },
    );

    await step("leave-blocked", "Ann, Maya's only manager, can't leave yet", ann, async () => {
      await ann.goto("/account");
      await ann.getByRole("button", { name: "Leave family" }).click();
      const sheet = ann.getByRole("dialog");
      await expect(sheet.getByRole("heading", { name: "You can't leave yet" })).toBeVisible();
      await expect(
        sheet.getByRole("list", { name: "Kids only you manage" }).getByRole("listitem"),
      ).toHaveText(["Maya"]);
      await expect(sheet.getByRole("button", { name: /Leave/ })).toHaveCount(0);
    });

    await step(
      "leave-family",
      "Cleo joins, then leaves from Account and lands on the no-family home",
      cleo,
      async () => {
        await cleo.goto(invite);
        await signInHere(cleo, `cleo-${run}@example.test`, "Cleo Park");
        await cleo.getByRole("button", { name: "Join the family" }).click();
        await expect(members(cleo).filter({ hasText: "Cleo Park" })).toHaveCount(1);
        await cleo.goto("/account");
        await cleo.getByRole("button", { name: "Leave family" }).click();
        const sheet = cleo.getByRole("dialog");
        await expect(
          sheet.getByRole("heading", { name: "Leave the Whitfield family?" }),
        ).toBeVisible();
        await sheet.getByRole("button", { name: "Leave family" }).click();
        await expect(
          cleo.getByRole("heading", { level: 1, name: "Start your family" }),
        ).toBeVisible();
        await ann.goto("/");
        await expect(members(ann).filter({ hasText: "Cleo Park" })).toHaveCount(0);
      },
      { blocking: false },
    );

    await step(
      "remove-member",
      "Cleo rejoins; Ann, the family's creator, removes her from her page",
      ann,
      async () => {
        await cleo.goto(invite);
        await cleo.getByRole("button", { name: "Join the family" }).click();
        await expect(members(cleo).filter({ hasText: "Cleo Park" })).toHaveCount(1);
        // Ben isn't the creator, so his view of Cleo has no Remove.
        await openList(ben, "Cleo Park");
        await expect(ben.getByRole("button", { name: "Remove from family" })).toHaveCount(0);
        await openList(ann, "Cleo Park");
        await ann.getByRole("button", { name: "Remove from family" }).click();
        const sheet = ann.getByRole("dialog");
        await expect(
          sheet.getByRole("heading", { name: "Remove Cleo Park from the family?" }),
        ).toBeVisible();
        await sheet.getByRole("button", { name: "Remove", exact: true }).click();
        await expect(
          ann.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
        ).toBeVisible();
        await expect(members(ann).filter({ hasText: "Cleo Park" })).toHaveCount(0);
        await cleo.goto("/");
        await expect(
          cleo.getByRole("heading", { level: 1, name: "Start your family" }),
        ).toBeVisible();
      },
      { blocking: false },
    );

    const drafts = ben.getByRole("list", { name: "Drafts" });
    const draft = (title: string) => drafts.getByRole("form", { name: title });

    await step(
      "import-links",
      "Ben pastes a note with three shop links; each becomes a draft, looked up",
      ben,
      async () => {
        await ben.goto("/my-list");
        await ben.getByTestId("import-wishes").click();
        await expect(
          ben.getByRole("heading", { level: 1, name: "Add wishes from links" }),
        ).toBeVisible();
        const link = (p: { path: string }) => `${shop.origin}${p.path}`;
        const note = [
          "For Christmas:",
          `- ${link(MUG)} (blue)`,
          `- ${link(KITE)}, for the beach`,
          `- ${link(LAMP)}.`,
          `- the mug again ${link(MUG)} and socks, no link`,
        ];
        await ben.getByRole("textbox", { name: "Links", exact: true }).fill(note.join("\n"));
        await expect(ben.getByTestId("link-count")).toHaveText("3 links found. Left out 1 repeat.");
        await ben.getByRole("button", { name: "Look them up" }).click();
        for (const product of [MUG, KITE, LAMP]) {
          await expect(draft(product.title).getByLabel("Price")).toHaveValue(product.price);
        }
        await expectPicture(draft(KITE.title));
      },
    );

    await step(
      "import-review",
      "Ben adds the mug with a note as a top wish, discards the kite, adds the rest",
      ben,
      async () => {
        const mug = draft(MUG.title);
        await mug.getByLabel(/Note for givers/).fill("The blue one");
        await mug.getByRole("checkbox", { name: "Top wish" }).check();
        await mug.getByRole("button", { name: "Add to my list" }).click();
        await expect(mug).toBeHidden();
        await draft(KITE.title).getByRole("button", { name: "Discard" }).click();
        await expect(draft(KITE.title)).toBeHidden();
        await ben.getByRole("button", { name: "Add all 1" }).click();
        await expect(ben.getByText("Added 1 wish to my list.")).toBeVisible();
        await ben.getByRole("link", { name: "See my list" }).click();
        const cards = ben.getByRole("list", { name: "My wishes" }).getByRole("listitem");
        await expect(cards).toHaveCount(2);
        await expect(cards.first()).toContainText(`${MUG.title}${MUG.shown}Top wish`);
        await expect(cards.nth(1)).toContainText(LAMP.shown);
        // The note went with it: the bundle opens to edit with it filled in.
        const saved = await openToEdit(ben, MUG.title);
        await expect(saved.getByLabel(/Note for givers/)).toHaveValue("The blue one");
        await saved.getByRole("button", { name: "Cancel" }).click();
        await expect(saved).toBeHidden();
      },
    );

    await step(
      "share-add",
      "Ben shares a link to /add (text only, as Android apps do); the wish fills in",
      ben,
      async () => {
        const text = `Look at this! ${shop.origin}${KITE.path}`;
        await ben.goto(`/add?${new URLSearchParams({ url: "", text })}`);
        const sheet = ben.getByRole("dialog");
        await expect(sheet.getByLabel("Product link")).toHaveValue(`${shop.origin}${KITE.path}`);
        await expect(sheet.getByLabel("What is it?")).toHaveValue(KITE.title);
        await expect(sheet.getByLabel("Price")).toHaveValue(KITE.price);
        await expectPicture(sheet, 2);
        await expect(ben).toHaveURL(/\/my-list$/);
        await sheet.getByRole("button", { name: "Add to my list" }).click();
        await expect(sheet).toBeHidden();
        await expect(
          ben.getByRole("list", { name: "My wishes" }).getByRole("listitem"),
        ).toHaveCount(3);
      },
    );

    await step(
      "account",
      "Ben opens Account from the header and renames himself",
      ben,
      async () => {
        await ben.goto("/");
        await ben.getByRole("banner").getByRole("link", { name: "Account" }).click();
        await expect(ben.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
        const main = ben.getByRole("main");
        await expect(main).toContainText(`Signed in as ben-${run}@example.test`);
        await expect(main).toContainText("You're in the Whitfield family.");
        const name = main.getByLabel("Your name in the family");
        await expect(name).toHaveValue("Ben Okafor");
        await name.fill("Benjamin Okafor");
        await main.getByRole("button", { name: "Save name" }).click();
        await expect(main.getByRole("status")).toHaveText("Saved.");
        // The new name is what the family sees, on Ben's home and on Ann's.
        for (const page of [ben, ann]) {
          await page.goto("/");
          await expect(members(page).filter({ hasText: "Benjamin Okafor" })).toHaveCount(1);
        }
        await ben.getByRole("banner").getByRole("link", { name: "Account" }).click();
        await expect(ben.getByRole("main").getByLabel("Your name in the family")).toHaveValue(
          "Benjamin Okafor",
        );
      },
    );

    await step("sign-out", "Ben signs out from Account", ben, async () => {
      await ben.getByRole("main").getByRole("button", { name: "Sign out" }).click();
      await expect(ben).toHaveURL(/\/sign-in$/);
      await ben.goto("/");
      await expect(ben).toHaveURL(/\/sign-in$/);
      await expect(ben.getByRole("form", { name: "Test sign-in" })).toBeVisible();
    });
  } finally {
    await ben.context().close();
    await cleo.context().close();
    await shop.close();
    finish();
  }
});
