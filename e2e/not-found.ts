import { expect, type Page } from "@playwright/test";

/** The app's not-found page (src/app/not-found.tsx): its heading and its one way out, home. */
export async function expectNotFoundPage(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Nothing to unwrap here" })).toBeVisible(
    { timeout: 20_000 },
  );
  await expect(page.getByRole("link", { name: "Back to your family" })).toHaveAttribute(
    "href",
    "/",
  );
  await expect(page.getByText("This page could not be found.")).toHaveCount(0);
}
