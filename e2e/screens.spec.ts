import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { OPEN_AFTER_MS, UNTIE_MS } from "../src/ui/motion";

/*
 * Review screenshots of the /dev gallery's list screens, saved as test attachments (and to
 * test-results/ in CI) for side-by-side comparison with mockups/under-wraps-r2: giver.html is
 * /dev/ui/list, owner.html is /dev/ui/owner, from the same fake family. Light and dark, retina.
 */
test.use({ deviceScaleFactor: 2 });

async function shoot(page: Page, testInfo: TestInfo, name: string, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  // The mockups' photos load lazily: bring every one in before the shot.
  await page.evaluate(() =>
    Promise.all(
      Array.from(document.images).map((img) => {
        img.loading = "eager";
        return img.decode().catch(() => {});
      }),
    ),
  );
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({
    path: testInfo.outputPath(file),
    fullPage,
    animations: "disabled",
  });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test(`screens: giver, opened wish, owner, ${scheme}`, async ({ page }, testInfo) => {
      await page.goto("/dev/ui/list?season=xmas");
      await shoot(page, testInfo, `giver-${scheme}`, true);
      await page.getByRole("button", { name: /^Le Creuset/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(600);
      await shoot(page, testInfo, `giver-open-${scheme}`);
      await page.keyboard.press("Escape");

      await page.goto("/dev/ui/owner?season=xmas");
      await shoot(page, testInfo, `owner-${scheme}`, true);

      await page.goto("/dev/ui?season=xmas");
      await shoot(page, testInfo, `gallery-${scheme}`, true);
    });
  });
}

test("screens, festive off", async ({ page }, testInfo) => {
  await page.goto("/dev/ui/list?season=off");
  await shoot(page, testInfo, "giver-off");
});

test("screens, untie frames at 0 / 125 / 250 / 375 / 500ms", async ({ page }, testInfo) => {
  // Hold the timer so the opened wish doesn't come up, then step the transitions by hand.
  await page.clock.install();
  await page.goto("/dev/ui/list?season=xmas");
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  const bundle = page.getByRole("button", { name: /^Kindle/ });
  const wish = page.locator("[data-wish]").filter({ has: bundle });
  await bundle.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const frame = (ms: number) =>
    wish.evaluate((el, at) => {
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = at;
      }
    }, ms);
  const box = (await bundle.boundingBox())!;
  const pad = 40;
  const clip = {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad),
    width: box.width + pad * 2,
    height: box.height + pad * 2,
  };

  for (const ms of [0, 125, 250, 375, UNTIE_MS]) {
    if (ms === 0) {
      await shootClip(page, testInfo, "untie-0", clip);
      await bundle.click();
      continue;
    }
    await frame(ms);
    await expect(wish).toHaveAttribute("data-state", "untying");
    await shootClip(page, testInfo, `untie-${ms}`, clip);
  }
  expect(OPEN_AFTER_MS).toBeLessThan(UNTIE_MS);
});

async function shootClip(
  page: Page,
  testInfo: TestInfo,
  name: string,
  clip: { x: number; y: number; width: number; height: number },
) {
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({ path: testInfo.outputPath(file), clip });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

test("recording, untie then the opened wish", async ({ browser, baseURL }, testInfo) => {
  const viewport = testInfo.project.use.viewport!;
  const context = await browser.newContext({
    baseURL,
    viewport,
    recordVideo: { dir: testInfo.outputPath("video"), size: viewport },
  });
  const page = await context.newPage();
  await page.goto("/dev/ui/list?season=xmas");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  for (const title of ["Fellow Stagg", "Kindle", "Barefoot"]) {
    const bundle = page.getByRole("button", { name: new RegExp(`^${title}`) });
    await bundle.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await bundle.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(1400);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }
  const video = page.video()!;
  await context.close();
  const file = testInfo.outputPath(`untie-${testInfo.project.name}.webm`);
  await video.saveAs(file);
  await testInfo.attach(`untie-${testInfo.project.name}.webm`, {
    path: file,
    contentType: "video/webm",
  });
});
