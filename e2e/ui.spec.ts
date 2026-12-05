import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { APP_NAME } from "../src/config/app";
import { OPEN_AFTER_MS, UNTIE_MS } from "../src/ui/motion";

const LIST = "/dev/ui/list";
const OWNER = "/dev/ui/owner";
const GALLERY = "/dev/ui";

/** A bundle on Ruth's list, by the start of its accessible name. */
const bundle = (page: Page, title = "Fellow Stagg") =>
  page.getByRole("button", { name: new RegExp(`^${title}`) });
/** The list item a bundle sits in, which carries its form and untie state. */
const wish = (page: Page, title = "Fellow Stagg") =>
  page.locator("[data-wish]").filter({ has: bundle(page, title) });

/**
 * Click a bundle and report, from inside the page, how long until the opened wish's <dialog>
 * opened.
 */
async function timeToOpened(page: Page, title: string) {
  await page.evaluate(() => {
    const w = window as unknown as { __opened: Promise<number>; __clickAt: number };
    w.__opened = new Promise<number>((resolve) => {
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
  await bundle(page, title).click();
  return page.evaluate(() => (window as unknown as { __opened: Promise<number> }).__opened);
}

for (const season of ["xmas", "off"] as const) {
  for (const path of [GALLERY, LIST, OWNER]) {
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

test("the opened wish is a bottom sheet on a phone and a 460px panel on the right on desktop", async ({
  page,
}, testInfo) => {
  await page.goto(LIST);
  await bundle(page).click();
  const dialog = page.getByRole("dialog", { name: "Fellow Stagg EKG Kettle" });
  await expect(dialog).toBeVisible();
  // The claim actions live in it.
  await expect(dialog.getByRole("button", { name: "I'll get this" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "I'll get this" })).toHaveCSS(
    "border-top-left-radius",
    "11px",
  );
  await page.waitForTimeout(500); // let it finish sliding in
  const box = (await dialog.boundingBox())!;
  const viewport = page.viewportSize()!;

  if (testInfo.project.name === "phone") {
    expect(box.width).toBe(viewport.width);
    expect(Math.round(box.y + box.height)).toBe(viewport.height);
    expect(box.y).toBeGreaterThan(0);
  } else {
    expect(box.width).toBe(460);
    expect(Math.round(box.x + box.width)).toBe(viewport.width);
    expect(box.y).toBe(0);
    expect(Math.round(box.height)).toBe(viewport.height);
  }
});

test("a wish without a picture shows its title in the opened wish, clear of the cloth", async ({
  page,
}) => {
  // No picture: the opened wish shows a strip of cloth instead, and nothing may lie over the title.
  await page.route("**/dev/img/**", (route) => route.abort());
  await page.goto(LIST);
  await bundle(page).click();
  const dialog = page.getByRole("dialog", { name: "Fellow Stagg EKG Kettle" });
  await expect(dialog.locator(".opened-photo-none")).toBeVisible();
  await page.waitForTimeout(500); // let it finish sliding in
  const title = dialog.getByRole("heading", { level: 2, name: "Fellow Stagg EKG Kettle" });
  const covered = await title.evaluate((h) => {
    const r = h.getBoundingClientRect();
    return [0.1, 0.5, 0.9].flatMap((x) =>
      [0.2, 0.8].map((y) => {
        const hit = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
        return hit && h.contains(hit) ? null : (hit?.className ?? "nothing");
      }),
    );
  });
  expect(covered.filter(Boolean)).toEqual([]);
});

test("focus is trapped in the opened wish and returns to the bundle on Esc", async ({ page }) => {
  await page.goto(LIST);
  const opener = bundle(page, "Le Creuset");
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
  await expect(wish(page, "Le Creuset")).toHaveAttribute("data-state", "tied");
});

test("Shift+Tab from the new-wish sheet's Close goes round to its last link, past the preview", async ({
  page,
}) => {
  await page.goto(OWNER);
  await page.getByTestId("add-wish").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Add a wish" })).toBeVisible();
  const close = sheet.getByRole("button", { name: "Close", exact: true });
  const last = sheet.getByRole("link", { name: "Paste several links at once" });
  await close.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
});

test("a focused bundle shows a visible ring and every bundle is at least 44px", async ({
  page,
}) => {
  await page.goto(LIST);
  await page.keyboard.press("Tab");
  const first = bundle(page, "Le Creuset");
  await first.focus();
  await expect(first).toHaveCSS("outline-style", "solid");
  await expect(first).toHaveCSS("outline-width", "3px");
  for (const box of await page
    .locator("[data-wish] .wrap")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test.describe("with reducedMotion: 'reduce'", () => {
  test.use({ reducedMotion: "reduce" });

  test("the opened wish just appears, and the bundle never unties", async ({ page }) => {
    await page.goto(LIST);
    const ms = await timeToOpened(page, "Fellow Stagg");
    expect(ms).toBeLessThan(200);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(wish(page)).toHaveAttribute("data-state", "tied");
    expect(await dialog.evaluate((d) => getComputedStyle(d).animationName)).toBe("none");
  });
});

test("the untie folds the flaps away with clip-path over 0.5s, and the wish opens at 380ms", async ({
  page,
}) => {
  await page.goto(LIST);
  const flap = wish(page, "Kindle").locator(".flap").first();
  await expect(flap).toHaveCSS("transition-property", "clip-path");
  await expect(flap).toHaveCSS("transition-duration", `${UNTIE_MS / 1000}s`);
  const tied = await flap.evaluate((el) => getComputedStyle(el).clipPath);

  const opened = timeToOpened(page, "Kindle");
  await expect(wish(page, "Kindle")).toHaveAttribute("data-state", "untying");
  await expect(page.getByRole("dialog")).toBeHidden();
  const ms = await opened;
  expect(ms).toBeGreaterThanOrEqual(OPEN_AFTER_MS - 20);
  expect(ms).toBeLessThan(1000);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(wish(page, "Kindle")).toHaveAttribute("data-state", "untied");
  await expect.poll(() => flap.evaluate((el) => getComputedStyle(el).clipPath)).not.toBe(tied);
  // The knot has lifted away.
  await expect(wish(page, "Kindle").locator(".knot")).toHaveCSS("opacity", "0");
});

test("every wrapped state carries a text chip; an open wish has none", async ({ page }) => {
  await page.goto(LIST);
  const expected: Record<string, [form: string, chip: string | null]> = {
    "Le Creuset": ["chip-in", "You + 2 chipping in"],
    "Fellow Stagg": ["open", null],
    Kindle: ["claimed", "Marcus has it"],
    Barefoot: ["bought", "Yours · bought"],
    "Penguin Clothbound": ["bought", "Priya · bought"],
  };
  for (const [title, [form, chip]] of Object.entries(expected)) {
    await expect(wish(page, title)).toHaveAttribute("data-form", form);
    const chips = wish(page, title).locator("[data-chip]");
    if (chip) await expect(chips).toHaveText(chip);
    else await expect(chips).toHaveCount(0);
  }
});

test("the owner's pile: every wish open, in one cloth, with no chip or flap", async ({ page }) => {
  await page.goto(OWNER);
  const wishes = page.getByRole("list", { name: "My wishes" }).locator("[data-wish]");
  await expect(wishes).toHaveCount(7);
  for (const form of await wishes.evaluateAll((els) => els.map((el) => el.dataset.form))) {
    expect(form).toBe("open");
  }
  const cloths = await page
    .locator("[data-wish] .wrap")
    .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-cloth")))]);
  expect(cloths).toEqual(["shippo-ai"]);
  await expect(page.locator("[data-chip], .flap, .cover")).toHaveCount(0);
});

test("the owner's bundle unties like any open wish, then opens to edit", async ({ page }) => {
  await page.goto(OWNER);
  await bundle(page, "Sony LinkBuds").click();
  await expect(wish(page, "Sony LinkBuds")).toHaveAttribute("data-state", "untying");
  const dialog = page.getByRole("dialog", { name: "Edit wish" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("What is it?")).toHaveValue("Sony LinkBuds S");
  await expect(wish(page, "Sony LinkBuds")).toHaveAttribute("data-state", "untied");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(bundle(page, "Sony LinkBuds")).toBeFocused();
  await expect(wish(page, "Sony LinkBuds")).toHaveAttribute("data-state", "tied");
});

test("the pile is 2 columns 36px apart on a phone and auto-fills 212px columns on desktop", async ({
  page,
}, testInfo) => {
  await page.goto(LIST);
  const pile = page.locator(".pile");
  const columns = (await pile.evaluate((el) => getComputedStyle(el).gridTemplateColumns))
    .split(" ")
    .map(parseFloat);
  await expect(pile).toHaveCSS("row-gap", testInfo.project.name === "phone" ? "36px" : "48px");
  if (testInfo.project.name === "phone") {
    expect(columns).toHaveLength(2);
    expect(columns[0]).toBeCloseTo(columns[1], 0);
  } else {
    expect(columns.length).toBeGreaterThanOrEqual(4);
    for (const width of columns) expect(width).toBeGreaterThanOrEqual(212);
  }
});

test("the winter layer is one switch: off hides every .xmas element and the page still lays out at 390", async ({
  page,
}) => {
  const visibleXmas = () =>
    page.evaluate(
      () =>
        Array.from(document.querySelectorAll(".xmas")).filter(
          (el) => el.getClientRects().length > 0,
        ).length,
    );

  // On (the root layout's default): snow on the night sky, a sprig by every knot.
  await page.goto(GALLERY);
  await expect(page.locator("html")).toHaveAttribute("data-season", "xmas");
  expect(await visibleXmas()).toBeGreaterThan(5);

  await page.goto(`${GALLERY}?season=off`);
  await expect(page.locator("html")).toHaveAttribute("data-season", "off");
  expect(await page.locator(".xmas").count()).toBeGreaterThan(5);
  expect(await visibleXmas()).toBe(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  // The base still renders: the pile, the bundles and the brand bar are all there.
  await expect(page.getByRole("list", { name: "Bundle states, giver" })).toBeVisible();
  await expect(page.locator("svg.bundle").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: APP_NAME, exact: true })).toBeVisible();
});

test("two quick taps leave exactly one wish open, and closing it returns to the pile", async ({
  page,
}) => {
  // The page's timers stand still, so Le Creuset can't open before the second tap however slow
  // the run. CSS transitions still play.
  await page.clock.install();
  await page.goto(LIST);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await bundle(page, "Le Creuset").click();
  await bundle(page, "Fellow Stagg").click();

  await page.clock.runFor(OPEN_AFTER_MS);
  await expect(page.getByRole("dialog", { name: /Fellow Stagg/ })).toBeVisible();
  await page.clock.runFor(800); // past where Le Creuset's would have opened
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(wish(page, "Le Creuset")).toHaveAttribute("data-state", "tied");

  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(bundle(page, "Fellow Stagg")).toBeFocused();
  await expect(wish(page, "Fellow Stagg")).toHaveAttribute("data-state", "tied");
});

test("a second tap on the untying bundle keeps focus on it", async ({ page }, testInfo) => {
  // A tap at the middle of the bundle, as a finger (phone) or the mouse (laptop) would land it.
  async function tapCreuset() {
    const box = (await bundle(page, "Le Creuset").boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
  // Timers stand still, so the bundle stays mid-untie for the second tap.
  await page.clock.install();
  await page.goto(LIST);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await tapCreuset();
  await expect(wish(page, "Le Creuset")).toHaveAttribute("data-state", "untying");
  await tapCreuset();
  await expect(bundle(page, "Le Creuset")).toBeFocused();

  await page.clock.runFor(OPEN_AFTER_MS);
  await expect(page.getByRole("dialog", { name: /Le Creuset/ })).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
});

test("the filter shows open wishes or the ones under wraps", async ({ page }) => {
  await page.goto(LIST);
  const show = page.getByRole("group", { name: "Show" });
  const visible = () => page.locator("[data-wish]").filter({ visible: true });
  await expect(visible()).toHaveCount(7);
  await show.getByRole("button", { name: "Open 3" }).click();
  await expect(visible()).toHaveCount(3);
  await show.getByRole("button", { name: "Under wraps 4" }).click();
  await expect(visible()).toHaveCount(4);
  await expect(show.getByRole("button", { name: "Under wraps 4" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("'My list' lands on the owner example", async ({ page }) => {
  await page.goto(LIST);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "My list" })
    .click();
  await expect(page).toHaveURL(/\/dev\/ui\/owner$/);
  await expect(page.getByRole("heading", { level: 1, name: "My list" })).toBeVisible();
});

test("the wordmark is a 44px touch target", async ({ page }) => {
  await page.goto(LIST);
  const box = (await page.getByRole("link", { name: APP_NAME, exact: true }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
});

for (const path of [LIST, OWNER]) {
  test(`${path} has no horizontal scroll, at 375px too`, async ({ page }) => {
    for (const width of [page.viewportSize()!.width, 375]) {
      await page.setViewportSize({ width, height: page.viewportSize()!.height });
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `at ${width}px`).toBe(0);
    }
  });
}

// The countdown arrives with hydration, so a line too wide for the bar widened only the loaded page:
// on a 320px phone "20 days to Christmas" ran past the edge, the page zoomed out, and the member
// page's pile left the place its skeleton keeps (e2e/loading-shell.spec.ts).
test("the brand bar holds the countdown on a 320px phone, whatever the day", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "the narrowest phone's bar");
  await page.setViewportSize({ width: 320, height: page.viewportSize()!.height });
  // A two-digit count, and three digits: the widest the line gets (from Dec 26).
  for (const [day, line] of [
    ["2026-12-05T12:00:00", "20 days to Christmas"],
    ["2026-12-26T12:00:00", "364 days to Christmas"],
  ] as const) {
    await page.clock.setFixedTime(new Date(day));
    await page.goto(`${LIST}?season=xmas`);
    await expect(page.getByRole("banner").locator(".days")).toHaveText(line);
    const fit = await page.evaluate(() => {
      const bar = document.querySelector(".appbar-in")!;
      const box = bar.getBoundingClientRect();
      const end = box.right - parseFloat(getComputedStyle(bar).paddingRight);
      const days = document.querySelector(".appbar .days")!.getBoundingClientRect();
      const page = document.documentElement;
      return {
        pastTheBar: Math.max(0, Math.round(days.right - end)),
        sideways: page.scrollWidth - page.clientWidth,
        barHeight: box.height,
      };
    });
    expect(fit, line).toEqual({ pastTheBar: 0, sideways: 0, barHeight: 60 });
  }
});

test("the viewer's bundle sits dead centre in the Account disc, and the disc and countdown stay put, at 900 to 1920, light and dark (#96)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "phone", "the disc is the laptop bar's");
  const banner = page.getByRole("banner");
  const bar = banner.locator(".appbar-in");
  const disc = banner.locator("a.me");
  const viewerBundle = banner.locator(".me-viewer svg");
  // The Christmas countdown, only there in the festive season.
  const countdown = banner.locator(".days");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [900, 1100, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${LIST}?season=xmas`);
      await expect(page.locator("html")).toHaveAttribute("data-season", "xmas");
      const r = (await bar.boundingBox())!;
      const d = (await disc.boundingBox())!;
      const b = (await viewerBundle.boundingBox())!;
      const c = (await countdown.boundingBox())!;
      const where = `${scheme} at ${width}px`;
      expect(d.width, `${where}: the disc is 44px`).toBe(44);
      expect(Math.abs(b.x + b.width / 2 - (d.x + d.width / 2)), `${where}: across`).toBeLessThan(1);
      expect(Math.abs(b.y + b.height / 2 - (d.y + d.height / 2)), `${where}: down`).toBeLessThan(1);
      // Where main put them: the laptop bar's 40px padding and the 10px gap after the disc, and the
      // disc's 14px margin and the 10px gap before it.
      const barEnd = r.x + r.width;
      expect(barEnd - (d.x + d.width), `${where}: the disc's right edge`).toBeCloseTo(40 + 10, 1);
      expect(d.y - r.y, `${where}: the disc's top`).toBeCloseTo((72 - 44) / 2, 1);
      expect(barEnd - (c.x + c.width), `${where}: the countdown's right edge`).toBeCloseTo(
        40 + 10 + 44 + 14 + 10,
        1,
      );
    }
  }
  await page.emulateMedia({ colorScheme: null });
});

test("the phone tab bar's Account icon is centred in its tab (#96)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "the tab bar is the phone's");
  await page.goto(LIST);
  const tab = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account" });
  const t = (await tab.boundingBox())!;
  const icon = (await tab.locator("svg").boundingBox())!;
  expect(Math.abs(icon.x + icon.width / 2 - (t.x + t.width / 2))).toBeLessThan(1);
});
