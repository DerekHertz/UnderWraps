import { expect, type Locator, type Page } from "@playwright/test";

// Wish bundles (#71), as the specs find them: each wish is a list item ([data-wish]) holding its
// bundle button, its title as a heading, and on a giver's pile its state chip ([data-chip]).

/** The wish titled `title` on the pile: its list item, with data-form and data-state. */
export function wishItem(scope: Page | Locator, title: string): Locator {
  return scope
    .locator("[data-wish]")
    .filter({ has: scope.getByRole("heading", { level: 2, name: title, exact: true }) });
}

/** The bundle itself: the button that unties it. */
export function bundleOf(scope: Page | Locator, title: string): Locator {
  return wishItem(scope, title).locator("button.wrap");
}

/** Its state chip; none on an open wish, and none ever on the owner's own pile. */
export function chipOf(scope: Page | Locator, title: string): Locator {
  return wishItem(scope, title).locator("[data-chip]");
}

/** Claim signals of any kind on a pile: a chip, a flap, a bought cover, or a wish that isn't open. */
export function wrapSignals(scope: Page | Locator): Locator {
  return scope.locator('[data-chip], .flap, .cover, [data-wish]:not([data-form="open"])');
}

/** On a list you edit: unties `title` and returns its edit sheet. */
export async function openToEdit(page: Page, title: string): Promise<Locator> {
  await bundleOf(page, title).click();
  const sheet = page.getByRole("dialog", { name: "Edit wish" });
  await expect(sheet).toBeVisible();
  return sheet;
}
