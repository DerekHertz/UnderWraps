import {
  expect as baseExpect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { seedFamily, signInAs } from "./seed";
import { TEST_AUTH_URL } from "./servers";

// What a page shows while its data loads (#75): its Suspense fallback holds the loaded page's room,
// so nothing jumps when the data arrives, and says it is loading to a screen reader. With
// JavaScript off, a page keeps the fallback it streamed first, so it can be measured as a person
// sees it. Fake users of one family (test sign-in, next dev), like e2e/cache-safety.spec.ts.
test.use({ baseURL: TEST_AUTH_URL });
const expect = baseExpect.configure({ timeout: 20_000 });

const WISHES = [
  { title: "Enamel camp mugs", url: "https://camp.example/mugs", priceCents: 28_00 },
  { title: "Field guide to mushrooms", url: "https://books.example/mushrooms", priceCents: 19_00 },
  { title: "Wool blanket", url: "https://home.example/blanket", priceCents: 120_00 },
];
const FAMILY_HEADING = { level: 1, name: "The Lindqvist family", exact: true } as const;
/** Every placeholder block (Skeleton, and the band's pale bars). */
const PLACEHOLDER = ".motion-safe\\:animate-pulse";

function runId(testInfo: TestInfo) {
  return `${testInfo.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function signInHere(page: Page, email: string, name: string) {
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(name);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
}

/** A new browser context like the project's, at `page`'s viewport (a test may resize it). */
function contextOptions(testInfo: TestInfo, page: Page) {
  const { isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const viewport = page.viewportSize() ?? testInfo.project.use.viewport;
  return { baseURL: TEST_AUTH_URL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
}

/** The family's two names: short, or long enough to wrap past one line on a phone. */
const SHORT = { ann: "Ann Lindqvist", ben: "Ben Okafor" };
const WRAPPING = {
  ann: "Alexandra Montgomery-Williams",
  ben: "Maximilian Featherstonehaugh-Ellsworth",
};
/** Names at the schema's 80 characters: a long compound one, and the widest letter 80 times. */
const COMPOUND = "Jean-Christophe-Emmanuel Montgomery-Williams de la Roche Saint-André de Beaumont";
const WIDEST = "W".repeat(80);
/** The smallest a name is set as the title (`--name-floor`, shell.css). */
const NAME_FLOOR = { phone: 24, laptop: 36 } as const;
/**
 * The widths each project checks the pile at: a phone's from the narrowest to the last before the
 * laptop breakpoint (900px, theme.css), and a laptop's from the breakpoint up.
 */
const WIDTHS = { phone: [320, 360, 390, 590, 899], laptop: [900, 1440] } as const;

/** Ann starts the family with her wishes; Ben joins through her invite link. Returns Ben. */
async function benInAnnsFamily(ann: Page, browser: Browser, testInfo: TestInfo, names = SHORT) {
  const run = runId(testInfo);
  await ann.goto("/");
  await signInHere(ann, `ann-${run}@example.test`, names.ann);
  await ann.getByLabel("Family name").fill("Lindqvist");
  await ann.getByRole("button", { name: "Create family" }).click();
  await expect(ann.getByRole("heading", FAMILY_HEADING)).toBeVisible();
  await ann.goto("/test/seed-list");
  await ann.getByLabel("Seed JSON").fill(JSON.stringify({ items: WISHES }));
  await ann.getByRole("button", { name: "Seed" }).click();
  await expect(ann).toHaveURL(`${TEST_AUTH_URL}/`);
  await ann.goto("/settings");
  const link = await ann.getByLabel("Invite link", { exact: true }).inputValue();
  const ben = await (await browser.newContext(contextOptions(testInfo, ann))).newPage();
  await ben.goto(link);
  await signInHere(ben, `ben-${run}@example.test`, names.ben);
  await ben.getByRole("button", { name: "Join the family" }).click();
  await expect(ben.getByRole("heading", FAMILY_HEADING)).toBeVisible();
  return ben;
}

/** `ben`'s session in a browser with JavaScript off: each page stays on its first fallback. */
async function withoutScripts(ben: Page, browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({
    ...contextOptions(testInfo, ben),
    javaScriptEnabled: false,
    storageState: await ben.context().storageState(),
  });
  return context.newPage();
}

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).first().boundingBox();
  expect(found, selector).not.toBeNull();
  return found!;
}

/** How far `heading`'s lines run past its box, in px: 0 when the whole name shows in it. */
function overrun(heading: Locator) {
  return heading.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
    return Math.max(0, Math.round(lines * lineHeight - node.clientHeight));
  });
}

/**
 * What hides any of `heading`'s text: a line outside its box, outside the band (which clips) or
 * past the page's edge, or a line a control on the band (the back link, Remove from family)
 * covers. A line is its line box, as tall as the line height: the display face's glyph box is
 * taller and overhangs it, letters or not. Empty when the whole name shows. Also the size it is
 * set at.
 */
function nameShown(heading: Locator) {
  return heading.evaluate((node) => {
    type Box = { left: number; right: number; top: number; bottom: number };
    const band = node.closest(".band")!;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
    const lines = [...range.getClientRects()]
      .filter((rect) => rect.width > 0)
      .map((rect) => {
        const middle = (rect.top + rect.bottom) / 2;
        const [top, bottom] = [middle - lineHeight / 2, middle + lineHeight / 2];
        return { left: rect.left, right: rect.right, top, bottom };
      });
    const holds = (box: Box, line: Box) => {
      const middle = (line.top + line.bottom) / 2;
      return (
        line.left >= box.left - 0.5 &&
        line.right <= box.right + 0.5 &&
        middle >= box.top &&
        middle <= box.bottom
      );
    };
    const meets = (a: Box, b: Box) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const page = { left: 0, right: document.documentElement.clientWidth, top: 0, bottom: Infinity };
    const hidden: string[] = [];
    lines.forEach((line, i) => {
      if (!holds(node.getBoundingClientRect(), line)) hidden.push(`line ${i + 1}: outside its box`);
      if (!holds(band.getBoundingClientRect(), line))
        hidden.push(`line ${i + 1}: outside the band`);
      if (!holds(page, line)) hidden.push(`line ${i + 1}: past the page's edge`);
      for (const control of band.querySelectorAll("a, button")) {
        if (meets(line, control.getBoundingClientRect())) {
          hidden.push(`line ${i + 1}: under "${control.textContent?.trim()}"`);
        }
      }
    });
    return { hidden, fontSize: parseFloat(getComputedStyle(node).fontSize) };
  });
}

/**
 * `viewer` opens `owner`'s list, then the same page with JavaScript off, which stays on its loading
 * skeleton: where the filter and the pile start in each.
 */
async function pileRows(viewer: Page, owner: string, browser: Browser, testInfo: TestInfo) {
  await viewer.goto("/");
  await viewer.getByRole("link", { name: new RegExp(`^${owner}`) }).click();
  const heading = viewer.getByRole("heading", { level: 1, name: owner, exact: true });
  await expect(heading).toBeVisible();
  expect(await overrun(heading), `${owner}: the whole name shows`).toBe(0);
  const shown = await nameShown(heading);
  const listPath = new URL(viewer.url()).pathname;
  const loaded = {
    filter: (await box(viewer, "main .pile-toolbar")).y,
    pile: (await box(viewer, "main .pile:not([data-skeleton])")).y,
  };
  const loadingPage = await withoutScripts(viewer, browser, testInfo);
  await loadingPage.goto(listPath);
  await expect(loadingPage.getByRole("status", { name: "Loading their list" })).toBeAttached();
  const loading = {
    filter: (await box(loadingPage, "main .pile-toolbar")).y,
    pile: (await box(loadingPage, `main [data-skeleton="pile"]`)).y,
  };
  await loadingPage.context().close();
  return { loaded, loading, shown };
}

/** Ann and Ben each seed the same wishes, Ben in Ann's family under `names`. Returns Ben. */
async function bothWithWishes(ann: Page, browser: Browser, testInfo: TestInfo, names = SHORT) {
  const ben = await benInAnnsFamily(ann, browser, testInfo, names);
  await ben.goto("/test/seed-list");
  await ben.getByLabel("Seed JSON").fill(JSON.stringify({ items: WISHES }));
  await ben.getByRole("button", { name: "Seed" }).click();
  await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);
  return ben;
}

for (const [names, kind] of [
  [SHORT, "short names"],
  [WRAPPING, "names that wrap on a phone"],
] as const) {
  test(`a member's list loads in the room it will take, for any viewer: the pile stays put (${kind})`, async ({
    page: ann,
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const ben = await bothWithWishes(ann, browser, testInfo, names);
    const { height } = ann.viewportSize()!;

    // At each width: Ben, a regular member, on Ann's list; Ann, who started the family, on Ben's,
    // where she also gets Remove from family.
    const loading: Record<string, unknown> = {};
    const loaded: Record<string, unknown> = {};
    for (const width of WIDTHS[testInfo.project.name as keyof typeof WIDTHS]) {
      await ben.setViewportSize({ width, height });
      await ann.setViewportSize({ width, height });
      const regular = await pileRows(ben, names.ann, browser, testInfo);
      await ann.goto("/");
      const creator = await pileRows(ann, names.ben, browser, testInfo);
      await expect(ann.getByRole("button", { name: "Remove from family" })).toBeVisible();
      loading[`${width}px`] = { regular: regular.loading, creator: creator.loading };
      loaded[`${width}px`] = { regular: regular.loaded, creator: creator.loaded };
    }

    expect(loading, "skeleton → loaded, at each width").toEqual(loaded);
    await ben.context().close();
  });
}

for (const names of [
  { ann: COMPOUND, ben: WIDEST },
  { ann: WIDEST, ben: COMPOUND },
]) {
  test(`an 80-character name shows whole, at a readable size, and the note keeps the pile's place (Ann ${names.ann === WIDEST ? "80 Ws" : "compound"})`, async ({
    page: ann,
    browser,
  }, testInfo) => {
    test.setTimeout(180_000);
    const ben = await bothWithWishes(ann, browser, testInfo, names);
    const floor = NAME_FLOOR[testInfo.project.name as keyof typeof NAME_FLOOR];

    // A name this long may grow the band, but never hides behind a control or shrinks past the
    // floor; the privacy note under it takes the room its skeleton keeps.
    const regular = await pileRows(ben, names.ann, browser, testInfo);
    await ann.goto("/");
    const creator = await pileRows(ann, names.ben, browser, testInfo);
    await expect(ann.getByRole("button", { name: "Remove from family" })).toBeVisible();

    for (const [viewer, rows] of [
      ["regular", regular],
      ["creator", creator],
    ] as const) {
      expect(rows.shown.hidden, `${viewer}: the whole name shows`).toEqual([]);
      expect(rows.shown.fontSize, `${viewer}: the name's size`).toBeGreaterThanOrEqual(floor);
      expect(
        rows.loading.pile - rows.loading.filter,
        `${viewer}: filter → pile, skeleton → loaded`,
      ).toBe(rows.loaded.pile - rows.loaded.filter);
    }
    await ben.context().close();
  });
}

test("a reader's own text spacing grows the title box under Remove from family, hiding nothing", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const names = { ann: SHORT.ann, ben: WRAPPING.ann };
  const ben = await benInAnnsFamily(ann, browser, testInfo, names);
  await ben.context().close();

  // The creator on Ben's list, with WCAG 2.2's text-spacing overrides (SC 1.4.12).
  await ann.goto("/");
  await ann.getByRole("link", { name: new RegExp(`^${names.ben}`) }).click();
  const heading = ann.getByRole("heading", { level: 1, name: names.ben, exact: true });
  await expect(heading).toBeVisible();
  await ann.addStyleTag({
    content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
      word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }`,
  });
  const remove = ann.getByRole("button", { name: "Remove from family" });
  await expect(remove).toBeVisible();

  expect((await nameShown(heading)).hidden, "the whole name shows").toEqual([]);
  expect(await overrun(heading), "the name's lines fit its box").toBe(0);
  const clipped = await remove.evaluate(
    (node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight,
  );
  expect(clipped, "Remove from family shows whole").toBe(false);
});

test("every page's loading fallback tells a screen reader it is loading", async ({
  page: ann,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const ben = await benInAnnsFamily(ann, browser, testInfo);
  await ben.getByRole("link", { name: /^Ann Lindqvist/ }).click();
  await expect(
    ben.getByRole("heading", { level: 1, name: "Ann Lindqvist", exact: true }),
  ).toBeVisible();
  const listPath = new URL(ben.url()).pathname;

  const loading = await withoutScripts(ben, browser, testInfo);
  const paths = ["/", listPath, "/shopping", "/my-list", "/kids", "/settings", "/account"];
  /** Per page, how many visible placeholders sit outside a named loading status. */
  const unannounced: Record<string, number> = {};
  for (const path of paths) {
    await loading.goto(path);
    const placeholders = loading.locator(PLACEHOLDER).filter({ visible: true });
    await expect(placeholders.first(), `${path}: shows its loading fallback`).toBeVisible();
    unannounced[path] = await placeholders.evaluateAll(
      (nodes) =>
        nodes.filter((node) => {
          const status = node.closest('[role="status"]');
          return !status?.getAttribute("aria-label")?.trim();
        }).length,
    );
  }
  expect(unannounced).toEqual(Object.fromEntries(paths.map((path) => [path, 0])));
  await loading.context().close();
  await ben.context().close();
});

test("each tab's loading shell has the app bar, with that tab marked (#89)", async ({
  browser,
}, testInfo) => {
  // Before #89 the bar waited for the session read, so a tap took it off the screen until the
  // server answered. With JavaScript off a page stays on the shell it streamed first, which is
  // what a prefetched tab shows the moment it is tapped.
  const [ann] = await seedFamily(testInfo, "Lindqvist", [{ name: "Ann Lindqvist", items: WISHES }]);
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: TEST_AUTH_URL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
    javaScriptEnabled: false,
  });
  await signInAs(context, ann);
  const page = await context.newPage();
  const tabs = {
    "/": "Family",
    "/my-list": "My list",
    "/shopping": "Shopping",
    "/account": "Account",
  };
  for (const [path, name] of Object.entries(tabs)) {
    await page.goto(path);
    await expect(
      page.locator('[role="status"][data-loading]').filter({ visible: true }).first(),
      `${path}: still on its loading shell`,
    ).toBeVisible();
    // One visible link per destination: the phone's tab bar, or the desktop's links and bundle.
    await expect(
      page.getByRole("banner").getByRole("link", { name, exact: true }),
      `${path}: the bar marks ${name}`,
    ).toHaveAttribute("aria-current", "page");
  }
  await context.close();
});
