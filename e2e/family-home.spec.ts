import { randomUUID } from "node:crypto";
import {
  expect as baseExpect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { wrapSignals } from "./bundles";
import { expectNotFoundPage } from "./not-found";
import { openAs, personPage, seedFamily, signInAs, type Adult } from "./seed";
import { PORT, TEST_AUTH_URL } from "./servers";

// The family home and a member's list, as fake users of one family (test sign-in, next dev). Lists
// and families are seeded through the test-mode seed routes (e2e/seed.ts).
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const MEMBER_URL = new RegExp(`^${TEST_AUTH_URL}/members/[0-9a-f-]{36}$`);

type Wish = { title: string; url: string; priceCents?: number | null; note?: string | null };

const BEN_WISHES: Wish[] = [
  {
    title: "Le Creuset 2 qt saucepan, Marseille blue",
    url: "https://www.kitchen.example/saucepan",
    priceCents: 210_00,
    note: "The small one! Mine finally chipped.",
  },
  {
    title: "Hario V60 pour-over starter kit",
    url: "https://coffee.example/v60",
    priceCents: 34_00,
  },
  {
    title: "Merino hiking socks, men's M",
    url: "https://socks.example/merino",
    priceCents: 26_00,
    note: "Any color but grey",
  },
  { title: "Songbirds jigsaw puzzle, 1000 pc", url: "https://puzzles.example/songbirds" },
  { title: "Sourdough class", url: "https://bakery.example/class", priceCents: 95_00 },
  { title: "Gel pens, black, 10 pack", url: "https://pens.example/gel", priceCents: 14_00 },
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

/**
 * Ann's Whitfield family with Ben in it, each with the given wishes and kids, seeded straight in
 * (e2e/seed.ts): joining itself is e2e/family.spec.ts's. Ben's page is on the family home.
 */
async function whitfields(
  ann: Page,
  browser: Browser,
  testInfo: TestInfo,
  lists: { ann?: Omit<Adult, "name">; ben?: Omit<Adult, "name"> } = {},
) {
  const [annSeed, benSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", ...lists.ann },
    { name: "Ben Okafor", ...lists.ben },
  ]);
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);
  await ben.goto("/");
  await expect(
    ben.getByRole("heading", { level: 1, name: "The Whitfield family", exact: true }),
  ).toBeVisible();
  return { ben };
}

function memberCards(page: Page) {
  return page.getByRole("list", { name: "Family members" }).getByRole("listitem");
}

async function horizontalOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/**
 * The phone header: the brand bar holds one row (60px), and every link on screen in it (the
 * wordmark, then the four tabs along the bottom) is a 44px touch target whose label fits on its line.
 */
async function expectPhoneHeader(page: Page) {
  const { bar, targets } = await page.getByRole("banner").evaluate((header) => ({
    bar: header.querySelector(".appbar-in")!.getBoundingClientRect().height,
    targets: [...header.querySelectorAll("a, button")]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        const { width, height } = el.getBoundingClientRect();
        const label = el.querySelector("span") ?? el;
        const lines = Math.round(
          label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight),
        );
        return { name: el.textContent!.trim(), width, height, lines };
      }),
  }));
  expect(bar).toBe(60);
  expect(targets.map((t) => t.name)).toEqual([
    "Under Wraps",
    "Family",
    "My list",
    "Shopping",
    "Account",
  ]);
  for (const t of targets) {
    expect.soft(t.height, `${t.name} height`).toBeGreaterThanOrEqual(44);
    expect.soft(t.width, `${t.name} width`).toBeGreaterThanOrEqual(44);
    expect.soft(t.lines, `${t.name} lines`).toBe(1);
  }
}

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({
    path: testInfo.outputPath(file),
    fullPage: true,
    animations: "disabled",
  });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

test("family home lists all members with my card first", async ({ page, browser }, testInfo) => {
  test.slow();
  const { ben } = await whitfields(page, browser, testInfo, {
    ann: { items: BEN_WISHES.slice(0, 2), kids: [{ name: "Maya", items: BEN_WISHES.slice(3, 4) }] },
    ben: { items: BEN_WISHES.slice(0, 3) },
  });

  await page.goto("/");
  // Your own row says how many wishes you have and nothing else; everyone else's also says how many
  // nobody is getting yet. Kids are listed apart, under who manages them.
  await expect(memberCards(page)).toHaveText([
    /^My list\s*2 wishes · Ann Whitfield\s*Add a wish$/,
    /^Ben Okafor\s*3 wishes · 3 still open$/,
    /^Maya\s*1 wish · 1 still open$/,
  ]);
  await expect(
    memberCards(page)
      .first()
      .getByRole("link", { name: /^My list/ }),
  ).toHaveAttribute("href", "/my-list");
  await expect(page.getByRole("heading", { level: 2, name: /^Kids/ })).toContainText(
    "you manage Maya's list",
  );
  await shoot(page, testInfo, "home");

  await ben.reload();
  await expect(memberCards(ben)).toHaveText([
    /^My list\s*3 wishes · Ben Okafor\s*Add a wish$/,
    /^Ann Whitfield\s*2 wishes · 2 still open$/,
    /^Maya\s*Managed by Ann Whitfield · 1 wish · 1 still open$/,
  ]);
  // Everyone wears the same cloth for every viewer: Ben's bundle on Ann's home is the one on his.
  const bensCloth = await ben
    .locator('[data-member="me"] [data-cloth]')
    .first()
    .getAttribute("data-cloth");
  expect(bensCloth).toMatch(/^[a-z]+-[a-z]+$/);
  await expect(
    memberCards(page).filter({ hasText: "Ben Okafor" }).locator("[data-cloth]"),
  ).toHaveAttribute("data-cloth", bensCloth!);
  // #5's invite link is still one tap from home.
  await expect(ben.getByRole("link", { name: "Get invite link" })).toHaveAttribute(
    "href",
    "/settings",
  );
  await ben.context().close();
});

test("opening a member shows their items", async ({ page, browser }, testInfo) => {
  test.slow();
  const { ben } = await whitfields(page, browser, testInfo, { ben: { items: BEN_WISHES } });

  await page.goto("/");
  await memberCards(page).filter({ hasText: "Ben Okafor" }).getByRole("link").click();
  await expect(page).toHaveURL(MEMBER_URL);
  await expect(
    page.getByRole("heading", { level: 1, name: "Ben Okafor", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("6 wishes").filter({ visible: true })).toBeVisible();

  const pile = page.getByRole("list", { name: "Ben Okafor's wishes" });
  await expect(pile.locator("[data-wish] h2")).toHaveText(BEN_WISHES.map((w) => w.title));
  await expect(pile.locator("[data-wish] button.wrap")).toHaveCount(BEN_WISHES.length);
  const columns = await page
    .locator(".pile")
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(testInfo.project.name === "phone" ? [2] : [4, 5]).toContain(columns);
  await shoot(page, testInfo, "list-filled");

  await pile.getByRole("button", { name: /^Le Creuset/ }).click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByRole("heading", { name: BEN_WISHES[0].title })).toBeVisible();
  await expect(detail.getByText("$210")).toBeVisible();
  await expect(detail.getByText("The small one! Mine finally chipped.")).toBeVisible();
  await expect(
    detail.getByRole("link", { name: new URL(BEN_WISHES[0].url).hostname.replace(/^www\./, "") }),
  ).toHaveAttribute("href", BEN_WISHES[0].url);
  // Nothing is claimed yet: every wish open, no chips, and the claim control offers it (#9).
  await expect(page.locator(".claim-tag")).toHaveCount(0);
  await expect(wrapSignals(page)).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "I'll get this" })).toBeEnabled();
  await ben.context().close();
});

test("empty member list shows empty state", async ({ page, browser }, testInfo) => {
  test.slow();
  const { ben } = await whitfields(page, browser, testInfo);

  await page.goto("/");
  await memberCards(page).filter({ hasText: "Ben Okafor" }).getByRole("link").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Ben Okafor", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: "Ben Okafor hasn't added anything yet" }),
  ).toBeVisible();
  await expect(page.getByRole("list", { name: "Ben Okafor's wishes" })).toHaveCount(0);
  await shoot(page, testInfo, "list-empty");
  await ben.context().close();
});

test("no horizontal scroll at 390px", async ({ page, browser }, testInfo) => {
  test.slow();
  const { ben } = await whitfields(page, browser, testInfo, {
    ann: { kids: [{ name: "Maximiliana Wilhelmina Featherstonehaugh-Whitfield" }] },
    ben: {
      items: [
        ...BEN_WISHES,
        {
          title: "Extraordinarily-long-unbroken-product-name-that-could-push-the-page-sideways",
          url: "https://a-very-long-store-hostname-for-testing-overflow.example/x",
          priceCents: 120_00,
        },
      ],
    },
  });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/");
  await expect(memberCards(page)).toHaveCount(3);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // The wordmark and the four tabs each fit on one line. Text widths differ a little between
  // platforms, so the bar must fit with room to spare: 375px is the narrowest common phone.
  await expectPhoneHeader(page);
  await page.setViewportSize({ width: 375, height: 844 });
  await expectPhoneHeader(page);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 390, height: 844 });

  await memberCards(page).filter({ hasText: "Ben Okafor" }).getByRole("link").click();
  await expect(page.getByRole("list", { name: "Ben Okafor's wishes" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goBack();
  await memberCards(page).filter({ hasText: "Maximiliana" }).getByRole("link").click();
  await expect(
    page.getByRole("heading", { level: 2, name: /hasn't added anything yet/ }),
  ).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await ben.context().close();
});

/**
 * Text that runs past the right edge of the viewport. The body clips sideways overflow, so the page
 * never scrolls and the document's scrollWidth can't see it: each text run is measured instead.
 */
async function textOffScreen(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const off: string[] = [];
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      // Screen-reader-only text (`sr-only`) sits in a 1px box on purpose.
      if ((node.parentElement?.getBoundingClientRect().width ?? 0) <= 1) continue;
      range.selectNodeContents(node);
      const right = Math.max(0, ...[...range.getClientRects()].map((r) => r.right));
      if (right > width + 0.5) off.push(`${node.textContent.trim().slice(0, 40)}… (${right}px)`);
    }
    return off;
  });
}

test("a long unbroken family name wraps instead of running off a phone", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  // 80 characters, the most a family name may have, with nowhere to break.
  const name = `Featherstonehaugh${"x".repeat(80 - "Featherstonehaugh".length)}`;
  const run = runId(testInfo);
  await page.goto("/");
  await signInHere(page, `ann-${run}@example.test`, "Ann Whitfield");
  await page.getByLabel("Family name").fill(name);
  await page.getByRole("button", { name: "Create family" }).click();
  const heading = page.getByRole("heading", { level: 1, name: `The ${name} family`, exact: true });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate((h) => h.scrollWidth - h.clientWidth)).toBeLessThanOrEqual(0);
  expect(await textOffScreen(page)).toEqual([]);
  await shoot(page, testInfo, "long-family-name");

  await page.goto("/settings");
  await expect(page.getByLabel("Invite link")).toBeVisible();
  expect(await textOffScreen(page)).toEqual([]);
  const link = await page.getByLabel("Invite link").inputValue();

  // The invite page names the family in its heading too.
  const ben = await newPerson(browser, testInfo);
  await ben.goto(link);
  await signInHere(ben, `ben-${run}@example.test`, "Ben Okafor");
  await expect(
    ben.getByRole("heading", { level: 1, name: `You're invited to the ${name} family` }),
  ).toBeVisible();
  expect(await textOffScreen(ben)).toEqual([]);
  await ben.context().close();
});

/** The URL of Ben's list, as Ann opens it from the family home. */
async function bensListUrl(ann: Page) {
  await ann.goto("/");
  await memberCards(ann).filter({ hasText: "Ben Okafor" }).getByRole("link").click();
  await expect(ann).toHaveURL(MEMBER_URL);
  return ann.url();
}

test("a member of another family, an unknown id and malformed ids are a real 404", async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.slow();
  const { ben } = await whitfields(page, browser, testInfo, {
    ben: { items: BEN_WISHES.slice(0, 1) },
  });
  const bensList = await bensListUrl(page);

  const [calSeed] = await seedFamily(testInfo, "Castillo", [{ name: "Cal Castillo" }]);
  const cal = await personPage(browser, testInfo, calSeed);
  await cal.goto("/");
  await expect(
    cal.getByRole("heading", { level: 1, name: "The Castillo family", exact: true }),
  ).toBeVisible();
  // Someone else's member, an id that is no member, and malformed ids (one that looks like a file
  // name): each is a real 404 that tells the outsider nothing about Ben.
  for (const url of [
    bensList,
    `/members/${randomUUID()}`,
    "/members/not-a-member-id",
    "/members/not-a-member.txt",
  ]) {
    const response = await cal.goto(url);
    expect(response!.status(), url).toBe(404);
    await expectNotFoundPage(cal);
    await expect(cal.locator("body")).not.toContainText("Ben Okafor");
    await expect(cal.locator("body")).not.toContainText(BEN_WISHES[0].title);
  }

  // The seed page doesn't exist in a production build.
  const prod = await request.get(`http://localhost:${PORT}/test/seed-list`, {
    headers: { cookie: "authjs.session-token=not-a-session" },
  });
  expect(prod.status()).toBe(404);
  expect(await prod.text()).toContain("Nothing to unwrap here");
  expect(await prod.text()).not.toContain("Seed JSON");

  // The production build answers a member 404 with a 404 status too (no test sign-in there, so
  // the malformed id is the case it can reach).
  const prodMember = await request.get(`http://localhost:${PORT}/members/not-a-member-id`, {
    headers: { cookie: "authjs.session-token=not-a-session" },
  });
  expect(prodMember.status()).toBe(404);
  expect(await prodMember.text()).toContain("Nothing to unwrap here");
  await cal.context().close();
  await ben.context().close();
});

test("your own member page opens My list, however the id is spelled", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { ben } = await whitfields(page, browser, testInfo);
  const bensList = await bensListUrl(page);
  const bensId = bensList.slice(bensList.lastIndexOf("/") + 1);
  for (const id of [bensId, bensId.toUpperCase()]) {
    await ben.goto(`/members/${id}`);
    await expect(ben, id).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  }
  await ben.context().close();
});

test("a giver's tab names whose list it is; the owner's and the kid editor's name nobody", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.slow();
  const [annSeed, benSeed] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield", items: BEN_WISHES.slice(0, 1), kids: [{ name: "Maya" }] },
    { name: "Ben Okafor", items: BEN_WISHES.slice(1, 2) },
  ]);
  const [maya] = annSeed.kidIds;
  await signInAs(ann.context(), annSeed);
  const ben = await personPage(browser, testInfo, benSeed);

  // A giver's view of someone else's list (#85): history and tabs can tell people apart.
  await ann.goto(`/members/${benSeed.memberId}`);
  await expect(ann).toHaveTitle("Ben Okafor's list · Under Wraps");
  await ben.goto(`/members/${annSeed.memberId}`);
  await expect(ben).toHaveTitle("Ann Whitfield's list · Under Wraps");
  await ben.goto(`/members/${maya}`);
  await expect(ben).toHaveTitle("Maya's list · Under Wraps");
  await ann.goto(`/members/${maya}`);
  await expect(ann).toHaveTitle("Maya's list · Under Wraps");

  // The owner's own pages, and the kid editor, keep fixed titles: nothing in a tab can hint at a
  // claim on a list its owner is looking at.
  await ann.goto(`/members/${annSeed.memberId}`);
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/my-list`);
  await expect(ann).toHaveTitle("My list · Under Wraps");
  await ann.goto(`/members/${maya}/edit`);
  await expect(ann.getByRole("heading", { level: 1, name: "Maya's list" })).toBeVisible();
  await expect(ann).toHaveTitle("Edit a kid's list · Under Wraps");
  await ben.context().close();
});

test("desktop rail: your own row keeps its count and name on one line", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "laptop", "the desktop rail");
  const [opal] = await seedFamily(testInfo, "Marigold", [
    { name: "Opal Marigold", items: BEN_WISHES.slice(0, 3) },
  ]);
  await openAs(page, opal);
  const row = page.locator('[data-member="me"]');
  await expect(row).toContainText("3 wishes · Opal Marigold");
  // The row at 1440 (#85): Add a wish sits under it, so the line beside the bundle has the rail's
  // width and the link is the bundle's height, not three lines of wrapped name.
  await page.evaluate(() => document.fonts.ready);
  const measure = () =>
    row.evaluate((li) => {
      const range = document.createRange();
      range.selectNodeContents(li.querySelector("small")!);
      const tops = [...range.getClientRects()]
        .filter((rect) => rect.width > 0)
        .map((rect) => Math.round(rect.top));
      return {
        lines: new Set(tops).size,
        link: li.querySelector("a")!.getBoundingClientRect().height,
      };
    });
  await expect.poll(measure).toEqual({ lines: 1, link: 56 });
  await expect(row.getByRole("link", { name: "Add a wish" })).toBeVisible();
  await shoot(page, testInfo, "home-rail");
});

test("desktop people panel: an odd row out takes the whole last row", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "laptop", "the two-column panel");
  const [ann] = await seedFamily(testInfo, "Whitfield", [
    { name: "Ann Whitfield" },
    { name: "Ben Okafor" },
    { name: "Cleo Park" },
    { name: "Dev Shah" },
  ]);
  await openAs(page, ann);
  const panel = page.getByRole("list", { name: "Family members: grown-ups" });
  await expect(panel.getByRole("listitem")).toHaveCount(3);
  // Three people in two columns (#85): no empty half-cell, and no divider beside one.
  const last = await panel.evaluate((ul) => {
    const li = ul.lastElementChild!;
    return {
      panel: ul.getBoundingClientRect().width,
      row: li.getBoundingClientRect().width,
      divider: getComputedStyle(li).borderRightWidth,
    };
  });
  expect(last.row).toBeCloseTo(last.panel, 0);
  expect(last.divider).toBe("0px");
  await shoot(page, testInfo, "home-odd-panel");
});
