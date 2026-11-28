import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { APP_NAME } from "../src/config/app";
import { UNWRAP_MS } from "../src/ui/motion";

const LIST = "/dev/ui/list";
const GALLERY = "/dev/ui";

/** A tile on Aunt Dee's list, by the start of its accessible name. */
const tile = (page: Page, title = "Sourdough class") =>
  page.getByRole("button", { name: new RegExp(`^${title}`) });

/**
 * Click a tile and report, from inside the page, how long until the detail <dialog> opened and which
 * data-state values the tile passed through.
 */
async function timeToDetail(page: Page, title: string) {
  await page.evaluate(() => {
    const w = window as unknown as { __detail: Promise<number>; __clickAt: number };
    w.__detail = new Promise<number>((resolve) => {
      const observer = new MutationObserver(() => {
        if (document.querySelector("dialog[open]")) {
          observer.disconnect();
          resolve(performance.now() - w.__clickAt);
        }
      });
      observer.observe(document.body, {
        attributes: true,
        subtree: true,
        attributeFilter: ["open"],
      });
    });
    document.addEventListener("pointerdown", () => (w.__clickAt = performance.now()), {
      capture: true,
      once: true,
    });
  });
  await tile(page, title).click();
  return page.evaluate(() => (window as unknown as { __detail: Promise<number> }).__detail);
}

for (const season of ["xmas", "off"] as const) {
  for (const path of [GALLERY, LIST]) {
    test(`${path} has zero serious/critical axe violations, festive ${season}`, async ({
      page,
    }) => {
      await page.goto(`${path}?season=${season}`);
      await expect(page.locator("html")).toHaveAttribute("data-season", season);
      await page.evaluate(() => document.fonts.ready);

      const results = await new AxeBuilder({ page }).analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(blocking.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([]);
      // Text contrast >= 4.5:1 everywhere (axe's color-contrast rule).
      expect(results.violations.filter((v) => v.id === "color-contrast")).toEqual([]);
      expect(results.passes.some((v) => v.id === "color-contrast")).toBe(true);
    });
  }
}

test("tile opens dialog on laptop and bottom sheet on phone", async ({ page }, testInfo) => {
  await page.goto(LIST);
  await tile(page).click();
  const dialog = page.getByRole("dialog", { name: "Sourdough class at Hearth & Crumb" });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(400); // let the sheet finish rising
  // "View product" is a secondary button: a 2px ink outline.
  await expect(dialog.getByRole("link", { name: "View product" })).toHaveCSS(
    "border-top-color",
    "rgb(31, 36, 64)",
  );
  const box = (await dialog.boundingBox())!;
  const viewport = page.viewportSize()!;

  if (testInfo.project.name === "phone") {
    expect(box.width).toBe(viewport.width);
    expect(Math.round(box.y + box.height)).toBe(viewport.height);
  } else {
    expect(box.width).toBe(480);
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(2);
    expect(box.y).toBeGreaterThan(0);
  }
});

test("focus is trapped in dialog and returns to the tile on Esc", async ({ page }) => {
  await page.goto(LIST);
  const opener = tile(page);
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();

  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test.describe("with reducedMotion: 'reduce'", () => {
  test.use({ reducedMotion: "reduce" });

  test("detail is visible within 200ms of click, and the tile never unties", async ({ page }) => {
    await page.goto(LIST);
    const ms = await timeToDetail(page, "Sourdough class");
    expect(ms).toBeLessThan(200);
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(tile(page)).toHaveAttribute("data-state", "wrapped");
    // The sheet fades in over the 120ms reduced-motion token instead of sliding.
    const animation = await page
      .getByRole("dialog")
      .evaluate(
        (d) => getComputedStyle(d).animationName + " " + getComputedStyle(d).animationDuration,
      );
    expect(animation).toBe("sheet-fade 0.12s");
  });
});

test("untie runs ~600ms then opens detail", async ({ page }) => {
  await page.goto(LIST);
  const opened = timeToDetail(page, "Sourdough class");
  await expect(tile(page)).toHaveAttribute("data-state", "untying");
  await expect(page.getByRole("dialog")).toBeHidden();
  const ms = await opened;
  expect(ms).toBeGreaterThanOrEqual(580);
  expect(ms).toBeLessThan(1000);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(tile(page)).toHaveAttribute("data-state", "untied");
  // The rest of the pile steps back while one gift is open.
  await expect(tile(page, "Hario V60")).toHaveCSS("opacity", "0.45");
});

test("festive toggle hides every .xmas element and the page still lays out with no horizontal scroll at 390", async ({
  page,
}) => {
  await page.goto(GALLERY);
  const toggle = page.getByRole("button", { name: "Festive touches" });
  const visibleXmas = () =>
    page.evaluate(
      () =>
        Array.from(document.querySelectorAll(".xmas")).filter(
          (el) => getComputedStyle(el).display !== "none",
        ).length,
    );

  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await visibleXmas()).toBeGreaterThan(5);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("html")).toHaveAttribute("data-season", "off");
  expect(await page.locator(".xmas").count()).toBeGreaterThan(5);
  expect(await visibleXmas()).toBe(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  // The base still renders: the pile, the banner and the header are all there.
  await expect(page.getByRole("list", { name: "Tile states, viewer" })).toBeVisible();
  await expect(page.getByRole("link", { name: APP_NAME, exact: true })).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await visibleXmas()).toBeGreaterThan(5);
});

test("festive touches off announces the plain occasion, not Christmas", async ({ page }) => {
  // The banner beside the switch, in the gallery's intro.
  const intro = page.locator("main > section").first();
  const shows = (text: string) => expect(intro.getByText(text, { exact: true })).toBeVisible();
  const hides = (text: string) => expect(intro.getByText(text, { exact: true })).toBeHidden();
  const toggle = page.getByRole("button", { name: "Festive touches" });

  await page.goto(`${GALLERY}?season=off`);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await shows("Maya turns 9");
  await shows("Wednesday, Feb 3 · 71 days");
  await hides("Christmas 2026");

  await toggle.click();
  await shows("Christmas 2026");
  await shows("Friday, Dec 25 · 31 days");
  await hides("Maya turns 9");

  await toggle.click();
  await shows("Maya turns 9");
  await hides("Christmas 2026");
});

test("two quick gift taps leave exactly one detail open, and closing it returns to the pile", async ({
  page,
}) => {
  // Its name starts with the "Claimed by you" chip.
  const creuset = () => page.getByRole("button", { name: /Le Creuset/ });
  // The page's timers stand still, so Le Creuset's detail can't open before the second tap however
  // slow the run. CSS animations still play.
  await page.clock.install();
  await page.goto(LIST);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await creuset().click();
  // Its cloth has fallen fully open: on laptop a corner now lies over Hario V60.
  await creuset().evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  await tile(page, "Hario V60").click();

  await page.clock.runFor(UNWRAP_MS);
  await expect(page.getByRole("dialog", { name: /Hario V60/ })).toBeVisible();
  await page.clock.runFor(800); // past where Le Creuset's untie would have finished
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(creuset()).toHaveAttribute("data-state", "wrapped");

  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(tile(page, "Hario V60")).toBeFocused();
  await expect(tile(page, "Hario V60")).toHaveAttribute("data-state", "wrapped");
});

test("a second tap on the opening gift keeps focus on it", async ({ page }, testInfo) => {
  const creuset = () => page.getByRole("button", { name: /Le Creuset/ });
  // A tap at the middle of the gift, as a finger (phone) or the mouse (laptop) would land it.
  async function tapCreuset() {
    const box = (await creuset().boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
  // Timers stand still, so the gift stays mid-untie for the second tap.
  await page.clock.install();
  await page.goto(LIST);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await tapCreuset();
  await creuset().evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  await expect(creuset()).toHaveAttribute("data-state", "untying");
  await tapCreuset();
  await expect(creuset()).toBeFocused();

  await page.clock.runFor(UNWRAP_MS);
  await expect(page.getByRole("dialog", { name: /Le Creuset/ })).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
});

test("'My list' lands on the owner example", async ({ page }) => {
  await page.goto(LIST);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "My list" })
    .click();
  await expect(page).toHaveURL(/\/dev\/ui#owner$/);
  const heading = page.getByRole("heading", { name: /^Owner view/ });
  await expect(heading).toBeInViewport();
  // Scrolled to it: the owner section starts at the top of the viewport.
  await expect
    .poll(() => page.locator("#owner").evaluate((el) => Math.round(el.getBoundingClientRect().top)))
    .toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test("the wordmark is a 44px touch target", async ({ page }) => {
  await page.goto(LIST);
  const box = (await page.getByRole("link", { name: APP_NAME, exact: true }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
});

test("/dev/ui/list has no horizontal scroll", async ({ page }) => {
  await page.goto(LIST);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
