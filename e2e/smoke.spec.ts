import { expect, test } from "@playwright/test";
import { APP_NAME } from "../src/config/app";

test("home page renders APP_NAME", async ({ page }, testInfo) => {
  await page.goto("/");
  // Signed out, "/" is sign-in: the wordmark leads it, above the pitch (the page's h1).
  await expect(page.getByRole("main").getByText(APP_NAME, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Everyone’s wishes/);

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
