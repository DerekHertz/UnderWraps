# Gift app verification map

This directory is the maintained source for verifying the user-facing behavior of the gift app. Read the index before driving the app, then use the matching feature file as the recipe. `pnpm verify` runs all of them in one journey (`verify/journey.spec.ts`); the step ids below are what its summary prints.

## Baseline preconditions

- Run through `pnpm verify`, which launches `next dev` on `VERIFY_PORT` (default 3200) with `AUTH_TEST_MODE=1`, a disposable `PGLITE_DATA_DIR`, and no `DATABASE_URL`. See [SKILL.md](../SKILL.md) for launch, doctor and cleanup.
- Start from an empty database. The journey creates its own fake users (`ann-<run>@example.test`, `ben-<run>@example.test`) and family; there is no shared seed to restore.
- Never drive an instance this run did not start.

## Driving conventions

- Prefer ARIA roles and accessible names over CSS selectors or DOM position. The CSS handles are the wish bundle's (#71): `[data-wish]` for a wish, `button.wrap` for its bundle and `[data-chip]` for its state chip, wrapped up in `e2e/bundles.ts`.
- Three people, three browser contexts (own cookies), same viewport. Ann owns (created) the family; Ben joins by invite; Cleo joins, leaves, rejoins and is removed.
- Every step asserts the resulting state, then takes one screenshot per viewport into `verification-artifacts/<timestamp>/<viewport>/NN-<id>.png`.
- The dev server compiles each route on first visit, so expectations wait up to 20 seconds.

## Proof and skip reporting

- A step that cannot reach its precondition reports a failure with the reason; later steps print `SKIP`. Never weaken a step to make it pass.
- A server action or RSC result is proof only when a visible state or a response body confirms it.
- Report the failing step id, viewport, error and `-FAILED.png` path, as the summary prints them.

## Features

- [Sign in](./sign-in.md) (`sign-in`): the test-only credentials sign-in on `next dev`.
- [Family and invite](./family-invite.md) (`create-family`, `copy-invite`, `second-user-joins`): create a family, copy its invite link, a second user joins.
- [Kids](./kids.md) (`add-kid`, `add-kid-items`): add a kid profile and fill its list as the manager.
- [Wishes](./wishes.md) (`add-items`, `autofill-link`, `picture-on-list`): add wishes with link and price to My list; link autofill fills one from a pasted link.
- [Import and share](./import-share.md) (`import-links`, `import-review`, `share-add`): paste many links, review the drafts, add or discard each; open a shared link at `/add`.
- [Browse and unwrap](./browse-unwrap.md) (`browse-member-list`, `picture-in-detail`, `unwrap-tile`): open a member's list from the family home and untie a tile.
- [Claims](./claims.md) (`claim`, `unclaim`, `owner-view-no-claims`, `manager-sees-kid-claims`): claim and unclaim, the owner never sees claims, a kid's manager does.
- [Bought, group gifts and My shopping list](./group-gifts.md) (`mark-bought`, `chip-in`, `shopping-list`, `shopping-list-contributor`): mark a claim bought, open it to chip-in, a second member joins, and both shopping lists.
- [Account](./account.md) (`account`, `sign-out`): the account page from the header, renaming yourself, signing out.
- [Leave and remove](./leave-remove.md) (`leave-blocked`, `leave-family`, `remove-member`): leaving a family from Account, the sole-manager block, the creator removing a member.

Not covered by this journey: Google sign-in (production only), the last adult deleting the family (`e2e/leave-remove.spec.ts` covers it), revoking or resetting an invite link, renaming or removing a kid, editing or deleting a wish beyond the price edit in `owner-view-no-claims`, the `/dev/ui` design gallery. `pnpm test:e2e` covers most of those.
