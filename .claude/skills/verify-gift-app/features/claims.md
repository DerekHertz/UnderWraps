# Claims

Anyone in the family can mark a wish "I'll get this" so nobody else buys it. Everyone sees who has it except the wish's owner, whose browser never receives anything about claims. A kid never signs in, so the adults who manage the kid see claims on the kid's list. Only the claimer can unclaim.

## Sub-features

- `claim` claims a wish from its detail.
- `unclaim` releases it.
- `owner-view-no-claims` the owner's pages and network responses carry no claim.
- `manager-sees-kid-claims` a kid's manager sees another member's claim on the kid's list.

## How to get to it (user POV)

- Open a bundle on someone else's list; the opened wish has `I'll get this` (and `Unclaim` once it is yours).
- The claimer's bundle wears their cloth with the chip `Yours`; others see `<First name> has it`; bought reads `Yours · bought` / `<First name> · bought`; a group gift `You + N chipping in` / `<First name> + N chipping in`. The owner sees every wish open, in their own cloth, with no chip.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ben is on Ann's list with the `Hario V60 pour-over kit` tile open (after `unwrap-tile`); Maya's list has two wishes (after `add-kid-items`).

- **Claim.** In the dialog choose `I'll get this`. It reads `Claimed by you` and offers `Unclaim`. Close it; the bundle's chip reads `Yours`. Screenshot `13-claim`.
- **Owner view.** Ben opens `/test/my-claims` (test-only) to read his claim id from the `My claim ids` list. Ann, with `recordResponses` attached, does a full load of `/my-list`, a client navigation to it from the home card, and a server action (edit a price). Pass when her page has no `.claim-tag`, no chip, flap or bought cover and no bundle that isn't open (`wrapSignals` in `e2e/bundles.ts`), no "getting it"/"Claimed"/"has it"/"Yours" text, no response of any kind contains the claim id or matches `/claim/i`, her `/my-list` responses never contain `Ben Okafor`, and her `/my-list` responses carried the claimed wish on all three channels (`GET html`, `GET rsc`, `POST rsc`; the family home doesn't count). Screenshot `15-owner-view-no-claims`.
- **Unclaim** (non-blocking: step 17 runs even if it fails). Ben reopens Ann's list, opens the bundle, chooses `Unclaim`; `I'll get this` is enabled again; closing shows the bundle open again, with no chip. Screenshot `16-unclaim`.
- **Manager.** Ben opens Maya's list and claims `LEGO treehouse`. Ann opens Maya's list: `Managed by you ·` is visible, the LEGO's chip reads `Ben has it`, and the other bundle has no chip. Screenshot `17-manager-sees-kid-claims`.
- **Break it on purpose.** Follow the recipe in [SKILL.md](../SKILL.md) ("After you touch redaction"): it backs up the two files, applies the two temporary edits, expects `FAIL 15 owner-view-no-claims` (`54/56`), and restores by copying the backups back, so unrelated work in `src` survives. Do not use `git checkout` or `git restore` on `src` to undo it.

## Gotchas

- The family home names Ben as a member, so "no `Ben Okafor` anywhere" is wrong for the owner's whole session; the name check applies to the owner's own list responses only.
- `/test/my-claims` and `/test/seed-list` exist only in test mode; they supply evidence (a claim id), never a shortcut for a user action. The journey adds wishes and kids through the real UI instead of `/test/seed-list`.
- Owner view runs while the claim is live (between `claim` and `unclaim`); reorder the steps and the check proves nothing.
- A manager may claim their own kid's wish and an owner can never claim their own; neither is driven here.
