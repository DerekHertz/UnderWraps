---
name: verify-gift-app
description: Prove the gift app (Next.js 16 web UI for family wishlists and hidden claims) works the way a user sees it. Drives every M1 and M2 flow in a real Chromium at 390x844 and 1440x900 against a local next dev with fake data, and writes screenshots plus a pass/fail summary. Reach for it before you say a change to auth, family, kids, lists, claims or UI is done.
---

# Verify the gift app

One command: `pnpm verify`. It boots its own server, drives the whole journey as fake users, tears the server down, and exits 0 only when every step passes at both viewports. Local and CI only; there is no production target and never will be (fake `@example.test` users only, no secrets).

## Launch

```sh
pnpm verify                      # CI=1 is set for you; allow up to 5 minutes
VERIFY_PORT=3300 pnpm verify     # if 3200 is taken (3100/3101 belong to `pnpm test:e2e`)
```

First time on a machine: `pnpm install` and `pnpm exec playwright install chromium`.

`scripts/verify.mjs` does the whole lifecycle, so never start a server yourself and never run one in the foreground by hand:

1. Refuses to run if the port is already in use (it never drives a server it didn't start).
2. Creates a fresh run directory, `verification-artifacts/<UTC timestamp>/`, and writes everything there. It never deletes or overwrites anything that already exists, never prunes older runs, and has no option to write anywhere else. It also makes a disposable PGlite folder in the OS temp dir (`PGLITE_DATA_DIR`, with `DATABASE_URL` blanked, so no real database is reachable).
3. Runs Playwright with `verify/playwright.config.ts`, whose `webServer` starts `pnpm exec next dev --port $VERIFY_PORT` with `AUTH_TEST_MODE=1` (the test-only sign-in exists only in `next dev`, never in a production build), migrations applied on first open. Ready means `/sign-in` answers; step 1 then proves the test sign-in form is really there.
4. Stops that server, deletes the scratch database, prints the summary. Screenshots and results stay in the run directory, which the summary prints.

It uses `next dev`, so first visits compile each route; a full run takes a few minutes. Do not run it twice at once in one checkout (two `next dev` servers fight over `.next/dev`).

## Doctor

Before driving anything by hand, or when a run looks odd, check read-only:

- `netstat -ano | findstr :3200` (or `lsof -i :3200`): nothing should listen. Something there is not ours; use another `VERIFY_PORT`.
- `node -v` is 22.13+ and `pnpm exec playwright --version` works; run `pnpm exec playwright install chromium` if the browser is missing.
- `NO RESULTS` in the summary means the server or browser never started: read the Playwright output above the summary.

## Drive

The journey is `verify/journey.spec.ts`: one test per viewport project (`phone` 390x844, `laptop` 1440x900), run one after the other against one server. `verify/steps.ts` wraps each step so it gets a result and a screenshot, and a failure names the step. Steps (the ids are what the summary prints):

| #   | id                          | who / what                                                                   |
| --- | --------------------------- | ---------------------------------------------------------------------------- |
| 01  | `sign-in`                   | Ann signs in through the test form                                           |
| 02  | `create-family`             | Ann creates the Whitfield family                                             |
| 03  | `copy-invite`               | Ann copies the invite link (real clipboard, read back)                       |
| 04  | `second-user-joins`         | Ben opens the invite signed out, signs in, joins                             |
| 05  | `add-kid`                   | Ann adds Maya on `/kids`                                                     |
| 06  | `add-items`                 | Ann adds 3 wishes on `/my-list`, one ticked "Top wish" (#53)                 |
| 07  | `add-kid-items`             | Ann adds 2 wishes to Maya's list                                             |
| 08  | `autofill-link`             | Ann pastes a fixture-shop link; name, price and picture fill in (#51)        |
| 09  | `picture-on-list`           | Ann saves it; her bundle shows the picture                                   |
| 10  | `browse-member-list`        | Ben opens Ann's list: top wish first, tagged; the mug's bundle has a picture |
| 11  | `picture-in-detail`         | Ben unties the mug; the opened wish shows the picture                        |
| 12  | `unwrap-tile`               | Ben unties a wish bundle                                                     |
| 13  | `claim`                     | Ben claims it                                                                |
| 14  | `mark-bought`               | Ben marks it bought and opens it to chip-in (#52)                            |
| 15  | `owner-view-no-claims`      | Ann's pages show no claim, and her network responses carry none (see below)  |
| 16  | `unclaim`                   | Ben unclaims it, confirming since it's bought                                |
| 17  | `manager-sees-kid-claims`   | Ben claims for Maya; Ann, her manager, sees the chip "Ben has it"            |
| 18  | `chip-in`                   | Ben opens Maya's LEGO to chip-in; Ann chips in                               |
| 19  | `shopping-list`             | Ben's shopping list: a solo gift bought, the group gift not counted          |
| 20  | `shopping-list-contributor` | Ann's shopping list, from Account: in on Ben's group gift                    |
| 21  | `leave-blocked`             | Ann, Maya's only manager, opens Leave family; the sheet names Maya (#50)     |
| 22  | `leave-family`              | Cleo joins, leaves from Account, lands on "Start your family"                |
| 23  | `remove-member`             | Cleo rejoins; Ben sees no Remove; Ann (creator) removes Cleo from her page   |
| 24  | `import-links`              | Ben pastes a note with 3 shop links + noise; 3 drafts fill in (#59)          |
| 25  | `import-review`             | Ben adds one (note, top wish), discards one, adds the rest with "Add all"    |
| 26  | `share-add`                 | Ben opens `/add?text=...<link>`; the new-wish sheet fills in; he adds it     |
| 27  | `account`                   | Ben opens Account from the header, renames himself; both homes show it       |
| 28  | `sign-out`                  | Ben signs out from Account; `/` sends him back to sign-in                    |

A failing step blocks the rest (they print `SKIP`, blocked by the first failure), except steps 15, 16, 18, 19, 20, 22 and 23, which never block: an owner-view, unclaim, chip-in, shopping-list, leave or remove failure is reported alongside everything after it, so the later steps still run (17 claims a different wish on a different list; 24 to 28 don't involve Cleo).

Owner view (step 15) reuses the approach of `e2e/claim-redaction.spec.ts`: `e2e/responses.ts` `recordResponses()` records every HTML, RSC and server-action response Ann's browser receives while she does a full load, a client navigation and a server action (editing a price). It asserts the claimed wish was rendered in Ann's own `/my-list` responses of all three channels (`GET html`, `GET rsc`, `POST rsc`; the family home doesn't count), no response contains the claim id (read from the test-only `/test/my-claims` page on Ben's side: evidence, not a driving shortcut), none matches `/claim/i` or mentions bought or a group gift (`bought`, `chip in`, `group gift`, `contribut`, `organiz`), and her own `/my-list` responses never name Ben. The family home legitimately names Ben as a member, so the name check is limited to the list.

Selectors are ARIA roles and accessible names (`getByRole("form", { name: "Test sign-in" })`, the `Family members` and `Maya's wishes` lists, the dialog buttons "I'll get this" and "Unclaim"), plus the bundle handles in `e2e/bundles.ts` (`[data-wish]`, `button.wrap`, `[data-chip]`). Per-feature recipes, preconditions and traps are in [features/](features/README.md); keep them current when UI copy changes.

## Evidence

Everything lands in this run's own `verification-artifacts/<timestamp>/` (gitignored, survives teardown; the final summary line prints the exact path):

- `phone/NN-<id>.png` and `laptop/NN-<id>.png`: one screenshot per step per viewport, taken after the step's assertions pass, with the Next dev badge hidden. A failing step writes `NN-<id>-FAILED.png` instead.
- `results/phone.json`, `results/laptop.json`: per-step status, duration and the first lines of the error.
- `playwright/`: traces for failed runs.
- stdout ends with the summary: `PASS`/`FAIL`/`SKIP` per step per viewport, each failing step with its error and screenshot, and one `verify: PASS|FAIL` line. Exit code 0 is a pass.

Proof standards: the journey uses the real UI for everything except sign-in (the test-only credentials form) and reading the claim id; each step asserts the resulting state (rendered tile, heading, status text, response bodies), and every step also fails on horizontal scroll at its viewport. No mocks; the only isolated boundary is Google sign-in, replaced by the test form.

After you touch redaction, break it on purpose once and confirm `pnpm verify` exits non-zero naming `owner-view-no-claims`, then undo your two edits. The mutation must keep `viewerIs: "owner"` and carry the live claim (returning `viewerView` for the owner does not work: `/my-list` then hits its owner-type guard and step 06 fails instead). Edit only these two files, and touch nothing else in `src`:

1. Copy `src/db/claims.ts` and `src/claims/redaction.ts` to a temp folder outside the repo (`cp` or `Copy-Item`). Do not edit either file again until step 4.
2. In `src/db/claims.ts` drop `, ne(claims.ownerMemberId, viewer)` from the `where` of `claimsVisibleTo`. In `src/claims/redaction.ts` change the call to `if (list.owner.id === viewer.id) return ownerView(list, viewer);` and the function to `function ownerView(list: UnredactedList, viewer: Viewer): OwnerListView { return { viewerIs: "owner", owner: list.owner, items: viewerView(list, viewer).items }; }`.
3. `pnpm verify` must exit non-zero with only `FAIL 15 owner-view-no-claims` (`GET html .../my-list names the claimer`, `54/56`).
4. Copy the two saved files back over the originals. That reverses exactly your two temporary edits and keeps every other change in the tree, including any unfinished redaction work in those same files; `git checkout` or `git restore` on `src` would throw it away.

## Cleanup

`pnpm verify` stops the server it started and deletes its scratch database itself, also on failure. After a run killed hard, find the leftover by port (see Doctor) and stop that one process id; never kill by name (`node`, `next`), other servers may be the user's. Leftover `gift-app-verify-*` folders in the OS temp dir are safe to delete. `verification-artifacts/` only grows: each run adds a folder and nothing removes old ones. Delete old run folders by hand when you want the space; the verifier never will.

## Helpers

- `pnpm verify` (`scripts/verify.mjs`): the entry point above. `VERIFY_PORT` (default 3200) is the only knob.
- `pnpm verify --project phone|laptop` (or `--list`): the only extra arguments, passed to Playwright through the same runner, so the port check, scratch database cleanup and run directory all apply. Any other argument (`--output`, `--reporter`, `--config`, ...) is refused with exit 2, so nothing can write outside the run directory. No summary table then: read the Playwright output or `verification-artifacts/<timestamp>/results/`. The Playwright config refuses to load outside `pnpm verify`, because a bare run would leave a scratch directory behind.

Related but different: `pnpm test:e2e` is the CI regression suite (production build plus a dev server on 3100/3101); `pnpm verify` is the user-journey proof with screenshots. `/maintain-verification-skill` keeps the feature map honest as the app changes.
