# Browse and unwrap

A family member opens another member's list from the family home and sees each wish as a furoshiki bundle (#71), tied as tightly as it is spoken for, with a text chip for every claimed state. Choosing a bundle unties it and opens the wish (a bottom sheet on a phone, a 460px panel on desktop): title, price, the shop's link, note, and the claim control.

## Sub-features

- `browse-member-list` opens a member's list from the family home; top wishes come first, tagged.
- `picture-in-detail` opens the autofilled wish and sees its picture.
- `unwrap-tile` unties a bundle and opens the wish.

## How to get to it (user POV)

- The family home (`/`): the lists named `Family members: you`, `Family members: grown-ups` and `Family members: kids` (match `Family members` to get all three), one link per member. Your own row also holds an `Add a wish` link.
- A bundle on that member's list: a `[data-wish]` list item holding the `button.wrap` bundle, its title as a level-2 heading, and (when claimed) a `[data-chip]` state chip. `e2e/bundles.ts` has the helpers.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ben is a family member (after `second-user-joins`); Ann's list has four wishes, one a top wish (three after `add-items`, the mug after `picture-on-list`).

- **Browse.** `ben.goto("/")`, choose the link starting `Ann Whitfield` in the `Family members` list. Heading `Ann Whitfield` (the name alone, on her cloth); exactly four bundles in this order: `Songbirds jigsaw puzzle` (the only one tagged `Top wish`), `Hario V60 pour-over kit`, `Merino hiking socks`, then the mug, whose bundle shows its picture.
- **Picture.** Click the mug's bundle: the dialog shows `$18.50` and its picture. Close it.
- **Unwrap.** Click the `Hario V60 pour-over kit` bundle. A dialog opens with that title as its heading, the price `$34`, and the line `Ann Whitfield will never see who picked it.`
- **Proof.** Screenshots `10-browse-member-list`, `11-picture-in-detail`, `12-unwrap-tile` (dialog open).

## Gotchas

- Bundles are buttons named by `aria-label` ("Hario V60 pour-over kit, $34. Open. Untie to see details."); their title is the heading under them. Find a wish by that heading (`wishItem` in `e2e/bundles.ts`), not by the button's text, which is empty.
- The dialog must be closed with its `Close` button before the next page-level action; the claim steps do this.
- Animations are disabled for screenshots, so the untie transition is not captured; the open dialog is.
