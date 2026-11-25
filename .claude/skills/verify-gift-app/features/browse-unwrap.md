# Browse and unwrap

A family member opens another member's list from the family home and sees each wish as a wrapped furoshiki tile. Choosing a tile unties it and opens its detail: title, price, link, note, and the claim control.

## Sub-features

- `browse-member-list` opens a member's list from the family home.
- `unwrap-tile` opens a tile's detail dialog.

## How to get to it (user POV)

- The family home (`/`): the `Family members` list, one link per member (a kid too).
- A tile (`button.gift`) on that member's list.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ben is a family member (after `second-user-joins`); Ann's list has three wishes (after `add-items`).

- **Browse.** `ben.goto("/")`, choose the link starting `Ann Whitfield` in the `Family members` list. Heading `Ann Whitfield's list`; exactly three `button.gift` tiles, each showing its title.
- **Unwrap.** Click the `Hario V60 pour-over kit` tile. A dialog opens with that title as its heading, the price `$34`, and the line `Ann Whitfield will never see who picked it.`
- **Proof.** Screenshots `08-browse-member-list`, `09-unwrap-tile` (dialog open).

## Gotchas

- Tiles are buttons, not links: find them by `button.gift`, not by role link.
- The dialog must be closed with its `Close` button before the next page-level action; the claim steps do this.
- Animations are disabled for screenshots, so the untie transition is not captured; the open dialog is.
