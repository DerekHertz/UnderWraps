# Claims

Anyone in the family can mark a wish "I'll get this" so nobody else buys it. Everyone sees who has it except the wish's owner, whose browser never receives anything about claims. A kid never signs in, so the adults who manage the kid see claims on the kid's list. Only the claimer can unclaim.

## Sub-features

- `claim` claims a wish from its detail.
- `unclaim` releases it.
- `owner-view-no-claims` the owner's pages and network responses carry no claim.
- `manager-sees-kid-claims` a kid's manager sees another member's claim on the kid's list.

## How to get to it (user POV)

- Open a gift tile on someone else's list; the detail has `I'll get this` (and `Unclaim` once it is yours).
- The claimer sees `Claimed by you` on the tile; others see `<Name> is getting it`; the owner sees nothing.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ben is on Ann's list with the `Hario V60 pour-over kit` tile open (after `unwrap-tile`); Maya's list has two wishes (after `add-kid-items`).

- **Claim.** In the dialog choose `I'll get this`. It reads `Claimed by you` and offers `Unclaim`. Close it; the tile reads `Claimed by you`. Screenshot `10-claim`.
- **Owner view.** Ben opens `/test/my-claims` (test-only) to read his claim id from the `My claim ids` list. Ann, with `recordResponses` attached, does a full load of `/my-list`, a client navigation to it from the home card, and a server action (edit a price). Pass when no `.claim-tag` or "getting it"/"Claimed" text is on her page, no response of any kind contains the claim id or matches `/claim/i`, her `/my-list` responses never contain `Ben Okafor`, and her `/my-list` responses carried the claimed wish on all three channels (`GET html`, `GET rsc`, `POST rsc`; the family home doesn't count). Screenshot `11-owner-view-no-claims`.
- **Unclaim** (non-blocking: step 13 runs even if it fails). Ben reopens Ann's list, opens the tile, chooses `Unclaim`; `I'll get this` is enabled again; closing shows no `.claim-tag` on the tile. Screenshot `12-unclaim`.
- **Manager.** Ben opens Maya's list and claims `LEGO treehouse`. Ann opens Maya's list: `Managed by you ·` is visible, the tile reads `Ben Okafor is getting it`, and the other tile has no claim tag. Screenshot `13-manager-sees-kid-claims`.
- **Break it on purpose.** Follow the recipe in [SKILL.md](../SKILL.md) ("After you touch redaction"): it backs up the two files, applies the two temporary edits, expects `FAIL 11 owner-view-no-claims` (`28/30`), and restores by copying the backups back, so unrelated work in `src` survives. Do not use `git checkout` or `git restore` on `src` to undo it.

## Gotchas

- The family home names Ben as a member, so "no `Ben Okafor` anywhere" is wrong for the owner's whole session; the name check applies to the owner's own list responses only.
- `/test/my-claims` and `/test/seed-list` exist only in test mode; they supply evidence (a claim id), never a shortcut for a user action. The journey adds wishes and kids through the real UI instead of `/test/seed-list`.
- Owner view runs while the claim is live (between `claim` and `unclaim`); reorder the steps and the check proves nothing.
- A manager may claim their own kid's wish and an owner can never claim their own; neither is driven here.
