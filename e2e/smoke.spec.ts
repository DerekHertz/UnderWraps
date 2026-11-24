import { expect, test } from "@playwright/test";
import { APP_NAME } from "../src/config/app";

test("home page renders APP_NAME", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: APP_NAME, exact: true })).toBeVisible();

  // No horizontal scroll at any project viewport (design brief #1).
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);

  const screenshot = await page.screenshot({
    path: testInfo.outputPath(`home-${testInfo.project.name}.png`),
    fullPage: true,
  });
  await testInfo.attach(`home-${testInfo.project.name}`, {
    body: screenshot,
    contentType: "image/png",
  });
});
