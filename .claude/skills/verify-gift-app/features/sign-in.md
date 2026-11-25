# Sign in

A signed-out visitor lands on `/sign-in`. Under `pnpm verify` the page also offers a test-only form that signs in any fake `@example.test` user without Google, then sends a user with no family to Create family.

## Sub-features

- `sign-in-test-form` signs in a fake user through the test form.
- `sign-in-redirect` sends a signed-out visitor to `/sign-in`, and back to where they were going.

## How to get to it (user POV)

- Open `/` signed out: redirected to `/sign-in`.
- Open an invite link (`/join/<token>`) signed out: the invite page asks them to sign in, and returns to it after.

## Driving it with Playwright (`verify/journey.spec.ts`)

Preconditions:

- `pnpm verify` is running its own `next dev` with `AUTH_TEST_MODE=1`. The form exists nowhere else.
- No browser session cookie for this context.

- **Open the app.** `ann.goto("/")`. The test form named `Test sign-in` appears.
- **Sign in.** Fill `Test email` with `ann-<run>@example.test` and `Test name` with `Ann Whitfield`, choose `Sign in as test user`. Step `sign-in` passes when the level-1 heading `Start your family` is visible.
- **Proof.** Screenshot `NN-sign-in.png` shows the Create family screen at both viewports.

## Gotchas

- Only `@example.test` emails are accepted, even in test mode.
- A production build (`next start`) never shows the form, so `pnpm verify` cannot use one.
- Email and name are unique per run (`<run>` suffix); a reused database would otherwise reuse the user.
