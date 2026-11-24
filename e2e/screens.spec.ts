import { expect, test, type Page, type TestInfo } from "@playwright/test";

/*
 * Review screenshots of the /dev gallery, saved as test attachments (and to test-results/ in CI) for
 * side-by-side comparison with mockups/final-a-furoshiki/screenshots. Retina, like the mockups.
 */
test.use({ deviceScaleFactor: 2 });

async function shoot(page: Page, testInfo: TestInfo, name: string, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}-${testInfo.project.name}.png`;
  const body = await page.screenshot({
    path: testInfo.outputPath(file),
    fullPage,
    animations: "disabled",
  });
  await testInfo.attach(file, { body, contentType: "image/png" });
}

for (const season of ["xmas", "off"] as const) {
  test(`screens, festive ${season}`, async ({ page }, testInfo) => {
    await page.goto(`/dev/ui/list?season=${season}`);
    await shoot(page, testInfo, `list-${season}`);
    await page.goto(`/dev/ui?season=${season}`);
    await shoot(page, testInfo, `gallery-${season}`, true);
  });
}

test("screens, detail after untie", async ({ page }, testInfo) => {
  await page.goto("/dev/ui/list?season=xmas");
  await page.getByRole("button", { name: /^Sourdough class/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await shoot(page, testInfo, "detail");
});

test("screens, untie frames at 0 / 130 / 260 / 390 / 600ms", async ({ page }, testInfo) => {
  // Hold the 600ms timer so the detail doesn't open, then scrub the CSS animations by hand.
  await page.clock.install();
  await page.goto("/dev/ui/list?season=xmas");
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  const gift = page.getByRole("button", { name: /^Sourdough class/ });
  await gift.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const frame = (ms: number) =>
    gift.evaluate((el, at) => {
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = at;
      }
    }, ms);
  const clip = async () => {
    const box = (await gift.boundingBox())!;
    const pad = 70;
    return {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: box.width + pad * 2,
      height: box.height + pad * 2,
    };
  };

  const area = await clip();
  for (const ms of [0, 130, 260, 390, 600]) {
    if (ms === 0) {
      await shootClip(page, testInfo, "untie-0", area);
      await gift.click();
      continue;
    }
    await frame(ms);
    await expect(gift).toHaveAttribute("data-state", "untying");
    await shootClip(page, testInfo, `untie-${ms}`, area);
  }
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

test("recording, untie then detail", async ({ browser, baseURL }, testInfo) => {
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
  for (const title of ["Sourdough class", "Claimed by you Le Creuset"]) {
    const gift = page.getByRole("button", { name: new RegExp(`^${title}`) });
    await gift.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await gift.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(1400);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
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
