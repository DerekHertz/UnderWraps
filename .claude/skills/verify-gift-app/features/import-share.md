# Import and share

Bulk import (#59): paste any text with product links at `/my-list/import` (or `/members/<kid>/import` for a kid's manager). Each different http(s) link becomes a draft on the server, looked up a few at a time through the same guarded fetcher as autofill. Each draft is the single-wish editor (link, name, price, picture, note, Top wish) with `Add to my list` and `Discard`; `Add all N` adds every valid draft at once. Nothing reaches the list until it is added. Drafts wait across reloads and visits.

Sharing: `/add?url=<link>` (iPhone Shortcut, Android share target) or `/add?text=...<link>...` (Android apps that share text) opens My list with the new-wish sheet on that link, looked up straight away. Setup steps are at `/help/share`; the manifest (`/manifest.webmanifest`) declares the share target.

## Sub-features

- `import-links`: Ben pastes a note with three fixture-shop links, one repeat and some words; three drafts fill in.
- `import-review`: Ben adds the mug with a note as a top wish, discards the kite, and adds the lamp with `Add all 1`.
- `share-add`: Ben opens `/add?url=&text=Look at this! <kite link>`; the sheet opens on the kite, filled in, and he adds it.

## How to get to it (user POV)

- My list: `Add from links` (`Add many from links` on an empty list), both `data-testid="import-wishes"`. A kid's list has the same button.
- With drafts waiting, My list shows "N imported wishes are waiting for you to check." with a `Review them` link.
- `/help/share` is linked from the import screen: "Send links from your phone's share button".

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions: Ben is a family member with an empty list; the fixture shop (`e2e/fixture-shop.ts`) serves `/mug`, `/kite`, `/lamp` and their `.svg` pictures.

- **Paste.** `getByRole("textbox", { name: "Links", exact: true })` (not `getByLabel("Links")`: the form is named "Paste links"). `link-count` reads `3 links found. Left out 1 repeat.`; choose `Look them up`.
- **Drafts.** `getByRole("list", { name: "Drafts" }).getByRole("form", { name: <product title> })` once looked up (named by the draft's heading). Before that a draft is a group named by its link.
- **Add / Discard.** In a draft form, `Add to my list` or `Discard`; the form goes. `Add all N` takes the drafts on screen; the status reads `Added N wishes to my list.`
- **Share.** `goto("/add?" + new URLSearchParams({ url: "", text }))`; the dialog's `Paste a product link` holds the link and the status line reads `Found it on shop.fixture.test. Fix anything that looks off.`; the address becomes `/my-list`.

## Gotchas

- Import has its own rate limit (100 links an hour per user, charged per batch when it starts); single-link autofill keeps its 30 per 10 minutes. A run that imports more than that in an hour gets "You've looked up a lot of links in the last hour".
- A list holds at most 50 drafts.
- Links the list already has (as a wish or a draft) are skipped and counted.
