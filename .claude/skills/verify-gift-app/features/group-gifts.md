# Bought, group gifts and My shopping list (#52)

The person who claims a gift is its organizer. They mark it bought and can open it to chip-in; other family members (never the wish's owner) chip in or leave, with no amounts. `/shopping` lists every gift you're getting, by person, with totals. None of it ever reaches the wish's owner.

## Sub-features

- `mark-bought` Ben marks his claim bought and opens it to chip-in; the tag reads `Bought by you`.
- `owner-view-no-claims` (see [Claims](./claims.md)) also asserts no response Ann receives mentions bought or a group gift.
- `unclaim` asks first because the gift is bought (`Unclaim this gift?`), then goes on `Yes, unclaim`.
- `chip-in` Ben opens Maya's LEGO to chip-in; Ann, Maya's manager, chips in (a kid's manager may, as they may claim).
- `shopping-list` Ben claims the paint set from Maya's list, follows the detail's `My shopping list` link, marks it bought there and checks the totals; the group gift is listed but not counted.
- `shopping-list-contributor` Ann opens her shopping list from Account: in on Ben's gift, with no bought switch.

## How to get to it (user POV)

- In a gift's detail (someone else's list): `Mark bought` / `Not bought yet`, `Open to chip-in` / `Close chip-in`, `Unclaim` for your own claim; `Chip in` or `Leave group gift` on someone else's group gift.
- `/shopping`: the `My shopping list` link on the family home (under the heading), on the Account page (in the family card) and in your own claim's detail. The phone header has no room for it.

## Driving it with Playwright (`verify/journey.spec.ts`)

- **Organizer.** In the detail, `Mark bought` then `Open to chip-in`; the detail shows `Bought by you` and `Group gift · 1 in`.
- **Contributor.** On the tile, `Group gift · 1 in`; in the detail, `Chip in`, then `Group gift · 2 in · you're in` and `In on it: Ben Okafor and Ann Whitfield`.
- **Shopping list.** Rows are `listitem`s inside the list named `Gifts for <person>`; the bought switch is the button named `Bought` with `aria-pressed`. The totals are the region named `Totals`: `You're getting 1 gift`, `for 1 person · 1 bought · $22 spent`, `Plus 1 group gift`. A contributor's totals read `You're in on 1 group gift`.

## Gotchas

- Unclaiming a bought gift, or one others are in, shows an `alertdialog` named `Unclaim this gift?` inside the detail; the server refuses an unconfirmed unclaim too, so a stale tab asks as well.
- Group gifts never add to `spent`, and a bought gift with no price is noted, not counted.
