# Account

A signed-in person opens `/account` from the header: their Google email, their family's name, their display name in that family (editable) and Sign out.

## Sub-features

- `account` opens Account from the header, checks email, family and name, renames, and sees the new name on the family home (theirs and another member's).
- `sign-out` signs out from the Account page; the session is gone, so `/` goes to sign-in.

## How to get to it (user POV)

- The header's account link: the person's initial (plus the word "Account" from 640px up), accessible name `Account`, on every signed-in page.
- Directly at `/account`. Signed out, it goes to `/sign-in?callbackUrl=%2Faccount`.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ben is a signed-in member of the Whitfield family (after `second-user-joins`). These are the last steps because Ben ends signed out.

- **Open it.** `ben.goto("/")`, then the `Account` link inside the `banner`. Level-1 heading `Your account`; `main` contains `Signed in as ben-<run>@example.test` and `You're in the Whitfield family.`; `Your name in the family` has the value `Ben Okafor`.
- **Rename.** Fill `Your name in the family` with `Benjamin Okafor`, choose `Save name`; the `status` reads `Saved.`. On both Ben's and Ann's family home exactly one `Family members` row contains `Benjamin Okafor`. Back on Account the field holds the new name.
- **Sign out.** Choose `Sign out` inside `main` (the header has its own); the URL ends `/sign-in`, and `ben.goto("/")` lands there again with the `Test sign-in` form.
- **Proof.** Screenshots `17-account`, `18-sign-out`.

## Gotchas

- There are two Sign out buttons on `/account` (header and page). Scope to `main`.
- Ben's own home card reads `My list` with his name underneath; Ann's shows his name as the row title. Match the row by text, not by its first line.
- A blank name keeps the old one and the field's description becomes `Add your name.`.
