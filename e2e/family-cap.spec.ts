import { expect, test } from "@playwright/test";
import { capPeople, capPerson } from "./cap-sessions";

// The family cap (DER-89) on the production build, seeded to FAMILY_CAP families
// (e2e/cap-seed.ts): the Create family form waitlists a late user and admits an approved one. That
// server also sets E2E_FAMILY_CAP far above the cap, and the late user still waits. That shows only
// that this build, with test sign-in off, applies FAMILY_CAP; the rule that a production build
// ignores the variable is proven by familyCap's tests in src/family/cap.test.ts.

const WAITLIST = { level: 1, name: "You're on the waitlist" } as const;
const START = { level: 1, name: "Start your family" } as const;

test("past the cap, Create family puts you on the waitlist, and you stay on it", async ({
  browser,
}, testInfo) => {
  const page = await capPerson(browser, testInfo, capPeople(testInfo).late);
  await page.goto("/");
  await expect(page.getByRole("heading", START)).toBeVisible();
  await page.getByLabel("Family name").fill("Lindqvist");
  await page.getByRole("button", { name: "Create family" }).click();

  await expect(page.getByRole("heading", WAITLIST)).toBeVisible();
  await expect(page.getByText("once there's a place for you")).toBeVisible();
  await expect(page.getByRole("form", { name: "Create family" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("waitlist.png"), fullPage: true });

  await page.reload();
  await expect(page.getByRole("heading", WAITLIST)).toBeVisible();
  await expect(page.getByRole("form", { name: "Create family" })).toHaveCount(0);
  await page.context().close();
});

test("once approved, you can start a family past the cap", async ({ browser }, testInfo) => {
  const page = await capPerson(browser, testInfo, capPeople(testInfo).approved);
  await page.goto("/");
  await expect(page.getByRole("heading", START)).toBeVisible();
  await page.getByLabel("Family name").fill("Okafor");
  await page.getByRole("button", { name: "Create family" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "The Okafor family", exact: true }),
  ).toBeVisible();
  await page.context().close();
});
