import {
  expect as baseExpect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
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

function contextOptions(testInfo: TestInfo) {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  return { baseURL: TEST_AUTH_URL, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
}

/** The family's two names: short, or long enough to wrap past one line on a phone. */
const SHORT = { ann: "Ann Lindqvist", ben: "Ben Okafor" };
const WRAPPING = {
  ann: "Alexandra Montgomery-Williams",
  ben: "Maximilian Featherstonehaugh-Ellsworth",
};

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
  const ben = await (await browser.newContext(contextOptions(testInfo))).newPage();
  await ben.goto(link);
  await signInHere(ben, `ben-${run}@example.test`, names.ben);
  await ben.getByRole("button", { name: "Join the family" }).click();
  await expect(ben.getByRole("heading", FAMILY_HEADING)).toBeVisible();
  return ben;
}

/** `ben`'s session in a browser with JavaScript off: each page stays on its first fallback. */
async function withoutScripts(ben: Page, browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({
    ...contextOptions(testInfo),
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
 * `viewer` opens `owner`'s list, then the same page with JavaScript off, which stays on its loading
 * skeleton: where the filter and the pile start in each.
 */
async function pileRows(viewer: Page, owner: string, browser: Browser, testInfo: TestInfo) {
  await viewer.goto("/");
  await viewer.getByRole("link", { name: new RegExp(`^${owner}`) }).click();
  const heading = viewer.getByRole("heading", { level: 1, name: owner, exact: true });
  await expect(heading).toBeVisible();
  expect(await overrun(heading), `${owner}: the whole name shows`).toBe(0);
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
  return { loaded, loading };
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
    const ben = await benInAnnsFamily(ann, browser, testInfo, names);
    await ben.goto("/test/seed-list");
    await ben.getByLabel("Seed JSON").fill(JSON.stringify({ items: WISHES }));
    await ben.getByRole("button", { name: "Seed" }).click();
    await expect(ben).toHaveURL(`${TEST_AUTH_URL}/`);

    // Ben, a regular member, on Ann's list; Ann, who started the family, on Ben's, where she also
    // gets Remove from family.
    const regular = await pileRows(ben, names.ann, browser, testInfo);
    await ann.goto("/");
    const creator = await pileRows(ann, names.ben, browser, testInfo);
    await expect(ann.getByRole("button", { name: "Remove from family" })).toBeVisible();

    expect({ regular: regular.loading, creator: creator.loading }, "skeleton → loaded").toEqual({
      regular: regular.loaded,
      creator: creator.loaded,
    });
    await ben.context().close();
  });
}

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
