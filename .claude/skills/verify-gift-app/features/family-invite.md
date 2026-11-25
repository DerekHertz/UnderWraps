# Family and invite

A signed-in user with no family creates one, copies its invite link from Family settings, and a second person opens that link, signs in and joins. Both then see each other on the family home.

## Sub-features

- `create-family` creates "The <name> family" with the creator as its first member.
- `copy-invite` copies the invite link to the clipboard from `/settings`.
- `second-user-joins` signs a newcomer in from the invite page and joins them.

## How to get to it (user POV)

- Create: the `Family name` field and `Create family` button on the Start your family screen.
- Copy: the `Get invite link` link on the family home, then `Copy invite link` on Family settings.
- Join: open the `/join/<43-character token>` link.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- Ann is signed in and has no family (after `sign-in`).
- The browser context has clipboard read and write permission (granted by the journey).

- **Create.** Fill `Family name` with `Whitfield`, choose `Create family`. Heading `The Whitfield family` appears and the `Family members` list reads `Ann Whitfield`.
- **Copy.** Choose `Get invite link`; heading `Family settings`. Choose `Copy invite link`. The status reads `Copied. Paste it in the family chat.` Read the clipboard back with `navigator.clipboard.readText()`; it ends in `/join/<43 chars>`.
- **Join.** In Ben's own context open that link signed out; the test sign-in form shows; sign in as `Ben Okafor`; heading `You're invited to the Whitfield family`; choose `Join the family`. Heading `The Whitfield family` and the `Family members` list reads Ben first, then Ann.
- **Proof.** Screenshots `02-create-family`, `03-copy-invite`, `04-second-user-joins`.

## Gotchas

- The clipboard step needs `clipboard-read` and `clipboard-write` granted; without them the app says it could not copy and selects the field instead.
- One family per user in M1: a second create for the same user does not make a second family.
- Reset link (not covered here) revokes the old token; the journey uses the link it just copied.
