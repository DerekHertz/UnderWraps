# Wishes

A signed-in member keeps their own list at My list: each wish has a product link, a title and a price (and an optional note). They add, edit and remove wishes there.

## Sub-features

- `add-items` adds wishes with link and price.
- `edit-price` edits a wish's price (exercised inside the owner-view step, as the server action).

## How to get to it (user POV)

- `My list` in the header, or the `My list` card on the family home: `/my-list`.
- `Add a wish` (`Add a first wish` on an empty list) opens the editor sheet. Both carry `data-testid="add-wish"`, which is what the journey clicks, so a copy tweak doesn't break it.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ann is a family member with an empty list (after `create-family`).

- **Open.** `ann.goto("/my-list")`; heading `My list`.
- **Add.** For each of three wishes: click the `add-wish` test id, fill `Product link` (`https://coffee.example/v60`), `What is it?` (`Hario V60 pour-over kit`), `Price` (`34`), choose `Add to my list`. The sheet closes and a row in the `My wishes` list shows the title, `$34`, and a link named by the host that goes to the full URL.
- **Edit price.** Choose `Edit <title>`, set `Price` to `27`, choose `Save changes`. The row shows `$27`.
- **Proof.** Screenshot `06-add-items`.

## Gotchas

- Prices are typed in dollars and shown with cents only when needed (`$26.50`, `$34`).
- Links must be http(s); a bare host gets `https://` added.
- Wish titles are unique per run only by content; the journey asserts on title text, so keep titles distinct.
