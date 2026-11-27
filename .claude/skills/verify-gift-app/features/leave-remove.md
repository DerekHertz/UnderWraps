# Leave and remove (#50)

Any adult can leave their family from `/account`. The family's creator (the adult who made it, or whoever inherited it) can remove another adult from that adult's page. Both delete the member's list and wishes and free the gifts they claimed.

## Sub-features

- `leave-blocked`: the only manager of a kid can't leave; the sheet names the kids and links to Kids I manage.
- `leave-family`: an adult who isn't the last one leaves and lands on the no-family home ("Start your family").
- `remove-member`: only the creator sees "Remove from family" on another adult's page; after removing, the member is gone from the family home and their own home is "Start your family".

Not in the journey (it would end the Whitfield family): the last adult leaving, which asks them to type the family's name and then deletes everything. `e2e/leave-remove.spec.ts` drives it, including a wrong name being refused.

## How to get to it (user POV)

- Leave: header `Account` link, then the `Leave family` button in the Your family card. The sheet is a `dialog`.
- Remove: family home, a member's row, then `Remove from family` under their name. Only the creator sees it, and never on a kid's page (kids are removed from Kids I manage by their manager).

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions: Ann created the Whitfield family and manages Maya; Ben has joined; `invite` holds the family's link. Cleo is a third browser context that isn't signed in yet.

- **Blocked.** `ann.goto("/account")`, `Leave family`. Dialog heading `You can't leave yet`; the list `Kids only you manage` has exactly `Maya`; no button in the dialog matches `/Leave/`.
- **Leave.** Cleo opens `invite`, signs in, `Join the family`. On `/account`, `Leave family`, dialog heading `Leave the Whitfield family?`, then the dialog's `Leave family`. Level-1 heading `Start your family`. Ann's family home has no `Cleo Park` row.
- **Remove.** Cleo opens `invite` again and joins. Ben opens Cleo's list: no `Remove from family`. Ann opens it, `Remove from family`, dialog heading `Remove Cleo Park from the family?`, button `Remove` (exact). Ann is back on the family home without Cleo; Cleo's `/` is `Start your family`.
- **Proof.** Screenshots `21-leave-blocked`, `22-leave-family`, `23-remove-member`.

## Gotchas

- The dialog's confirm button and the page's opener are both named `Leave family`: scope the confirm to `getByRole("dialog")`.
- `Remove` needs `exact: true`; the opener is `Remove from family`.
- A left or removed person can rejoin with the current link: removal is not a ban. Resetting the link in Settings stops that.
