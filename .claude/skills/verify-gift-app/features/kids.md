# Kids

An adult adds a kid profile (a member who never signs in) and manages it: the kid has its own list, which the manager edits in the same editor as My list. The family home shows the kid with a badge.

## Sub-features

- `add-kid` adds a kid on `/kids` ("Kids I manage").
- `add-kid-items` adds wishes to the kid's list from the kid's editor.
- `manager-view` shows "Managed by you" on the kid's list for the manager (the claim half is in [Claims](./claims.md)).

## How to get to it (user POV)

- `/kids` (the Kids I manage screen): the `Kid's name` field and `Add kid` button.
- `Edit <name>'s list` link on a kid's row opens `/members/<id>/edit`.
- Open a kid from the family home like any member.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ann is a signed-in family member (after `create-family`).

- **Add the kid.** `ann.goto("/kids")`, fill `Kid's name` with `Maya`, choose `Add kid`. A row in the `Kids I manage` list contains `Maya`.
- **Fill her list.** Choose `Edit Maya's list`; heading `Maya's list`. For each wish: click the `add-wish` test id (`Add a wish` / `Add a first wish`), fill `Paste a product link`, `What is it?`, `Price`, choose `Add to Maya's list`. Each appears in the `Maya's wishes` list, an open bundle in Maya's cloth with its price; opened, its edit form holds the product link.
- **Proof.** Screenshots `05-add-kid`, `07-add-kid-items`.

## Gotchas

- The list label differs by owner: `My wishes` on My list, `<Kid>'s wishes` on a kid's editor; the submit button reads `Add to my list` versus `Add to <Kid>'s list`.
- Removing a kid deletes their list and claims (not covered by this journey).
