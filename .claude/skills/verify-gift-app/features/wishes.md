# Wishes

A signed-in member keeps their own list at My list: each wish has a product link, a title and a price (and an optional note), and can be flagged "Top wish" (#53), which puts it first with a tag. They add, edit and remove wishes there. Since #71 each wish is an open bundle in the owner's own cloth (never any claim signal); tapping one unties it and opens it to edit, with `Remove` in the edit sheet.

## Sub-features

- `add-items` adds wishes with link and price, one of them as a top wish.
- `edit-price` edits a wish's price (exercised inside the owner-view step, as the server action).
- `autofill-link` pastes a product link; the editor fills the empty name, price and picture from the page (#51).
- `picture-on-list` saves that wish; its bundle shows the picture.

## How to get to it (user POV)

- `My list` in the header (tab bar or brand bar), or the `My list` row on the family home: `/my-list`. Its `Add a wish` link opens `/add`, My list with the new-wish sheet open.
- `Add a wish` on the cloth header (`Add a first wish` on an empty list) opens the editor sheet. Both carry `data-testid="add-wish"`, which is what the journey clicks, so a copy tweak doesn't break it. The dashed Add tile at the end of the pile does the same, without the test id.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ann is a family member with an empty list (after `create-family`).

- **Open.** `ann.goto("/my-list")`; heading `My list`.
- **Add.** For each of three wishes: click the `add-wish` test id, fill `Paste a product link` (`https://coffee.example/v60`), `What is it?` (`Hario V60 pour-over kit`), `Price` (`34`), choose `Add to my list`. The sheet closes and a bundle in the `My wishes` list shows the title and `$34`; opened, its edit form holds the full product link. For `Songbirds jigsaw puzzle` also tick the `Top wish` checkbox: it becomes the first bundle, tagged `Top wish`.
- **Edit price.** Tap the wish's bundle (`openToEdit` in `e2e/bundles.ts`); the `Edit wish` sheet opens after the untie. Set `Price` to `27`, choose `Save changes`. The bundle shows `$27`.
- **Proof.** Screenshot `06-add-items`.
- **Autofill.** The journey starts a pretend shop on 127.0.0.1 (`e2e/fixture-shop.ts`, `startFixtureShop()`). Click `add-wish`, write `http://shop.fixture.test:<port>/mug` to the clipboard and press `ControlOrMeta+V` in `Paste a product link`. The status line reads `Found it on shop.fixture.test. Fix anything that looks off.`, and `What is it?`, `Price` and `Picture link` hold the mug's name, `18.50` and `.../mug.svg`; the picture box (`[data-product-image] img`) has a non-zero `naturalWidth`. Screenshot `08-autofill-link`.
- **Save.** `Add to my list`; the mug's bundle shows `$18.50` and its picture. Screenshot `09-picture-on-list`.

## Gotchas

- Link autofill only reaches `shop.fixture.test` in test mode (`src/links/test-fixture.ts`): the server maps that one name to 127.0.0.1, and the browser does too through the `--host-resolver-rules` flag in `verify/playwright.config.ts`. Every other private address stays refused, so pasting `http://127.0.0.1:...` fills nothing.
- Autofill never overwrites a field that already has text; it fills only the empty ones.

- Prices are typed in dollars and shown with cents only when needed (`$26.50`, `$34`).
- Links must be http(s); a bare host gets `https://` added.
- Wish titles are unique per run only by content; the journey asserts on title text, so keep titles distinct.
