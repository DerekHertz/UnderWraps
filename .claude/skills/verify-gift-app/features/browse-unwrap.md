# Browse and unwrap

A family member opens another member's list from the family home and sees each wish as a wrapped furoshiki tile. Choosing a tile unties it and opens its detail: title, price, link, note, and the claim control.

## Sub-features

- `browse-member-list` opens a member's list from the family home; top wishes come first, tagged.
- `picture-in-detail` opens the autofilled wish and sees its picture.
- `unwrap-tile` opens a tile's detail dialog.

## How to get to it (user POV)

- The family home (`/`): the lists named `Family members: you`, `Family members: grown-ups` and `Family members: kids` (match `Family members` to get all three), one link per member. Your own row also holds an `Add a wish` link.
- A tile (`button.gift`) on that member's list.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ben is a family member (after `second-user-joins`); Ann's list has four wishes, one a top wish (three after `add-items`, the mug after `picture-on-list`).

- **Browse.** `ben.goto("/")`, choose the link starting `Ann Whitfield` in the `Family members` list. Heading `Ann Whitfield's list`; exactly four `button.gift` tiles in this order: `Songbirds jigsaw puzzle` (the only one tagged `Top wish`), `Hario V60 pour-over kit`, `Merino hiking socks`, then the mug, whose tile shows its picture.
- **Picture.** Click the mug's tile: the dialog shows `$18.50` and its picture. Close it.
- **Unwrap.** Click the `Hario V60 pour-over kit` tile. A dialog opens with that title as its heading, the price `$34`, and the line `Ann Whitfield will never see who picked it.`
- **Proof.** Screenshots `10-browse-member-list`, `11-picture-in-detail`, `12-unwrap-tile` (dialog open).

## Gotchas

- Tiles are buttons, not links: find them by `button.gift`, not by role link.
- The dialog must be closed with its `Close` button before the next page-level action; the claim steps do this.
- Animations are disabled for screenshots, so the untie transition is not captured; the open dialog is.
