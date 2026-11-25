# gift-app

Gift-giving app for large families: shared wishlists, hidden claims, no duplicate gifts.

## Development

Requires Node 22 (22.13+) and pnpm (version pinned in `package.json` `packageManager`). Only the Node 22 line is supported (`engines.node` is `^22.13.0`; CI runs it via `.nvmrc`), and `engineStrict` makes `pnpm install` fail on any other version.

```sh
pnpm install
pnpm dev            # http://localhost:3000
```

| Command                 | What it does                                                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm lint`             | ESLint (next/core-web-vitals + typescript)                                                                                                                                                                                                                               |
| `pnpm format:check`     | Prettier check (`pnpm format` to fix)                                                                                                                                                                                                                                    |
| `pnpm typecheck`        | `next typegen && tsc --noEmit`                                                                                                                                                                                                                                           |
| `pnpm test`             | Vitest unit tests (`src/**/*.test.ts(x)`)                                                                                                                                                                                                                                |
| `pnpm test:e2e`         | Playwright (Chromium, `phone` 390×844 + `laptop` 1440×900) runs `next build`, starts a fresh `next start` on port 3100 (`E2E_PORT`), then tests it; `pnpm e2e` is an alias                                                                                               |
| `pnpm verify`           | Drives every M1 user flow like a real user at 390×844 and 1440×900 on its own local `next dev` with fake data; screenshots in a fresh `verification-artifacts/<timestamp>/` per run, pass/fail summary, non-zero exit on any failure (see [Verification](#verification)) |
| `pnpm check`            | lint + format check + typecheck + unit tests                                                                                                                                                                                                                             |
| `pnpm smoke:prod <url>` | Read-only checks that a deployed URL is a production build: sign-in offers Google only, `/dev/ui` and `/test/*` are not served                                                                                                                                           |
| `pnpm smoke:local`      | `next build` + `next start` on a free port with a throwaway PGlite database, then the same checks                                                                                                                                                                        |

## Verification

`pnpm verify` proves the app works the way a user experiences it, which unit tests and the e2e suite don't: sign in, create a family, copy the invite, a second user joins, add a kid, add wishes (link and price), browse a member's list, unwrap a tile, claim and unclaim, the owner's view carries no claims (including every network response), and a kid's manager sees the kid's claims. It runs against a local `next dev` with the test-only sign-in and a disposable PGlite database, never production. The port is `VERIFY_PORT` (default 3200); the first run needs `pnpm exec playwright install chromium`.

It writes one screenshot per step per viewport to `verification-artifacts/<timestamp>/{phone,laptop}/` (gitignored; each run gets its own new folder and nothing is ever deleted or overwritten), prints a PASS/FAIL/SKIP line per step, and exits non-zero naming the failing step. The agent-facing skill, with the per-feature map, is `.claude/skills/verify-gift-app/` (Claude Code finds project skills there). `pnpm test:e2e` stays the CI regression suite.

## Database

Drizzle ORM on Postgres: Neon in production, [PGlite](https://pglite.dev) (in-process Postgres) everywhere else, so tests and CI need no database secret. `getDb()` in `src/db/index.ts` picks Neon when `DATABASE_URL` is set, otherwise PGlite (in-memory, or on disk at `PGLITE_DATA_DIR`) with migrations applied on open. On Neon the app uses node-postgres (`pg`) on the pooled URL, with `attachDatabasePool` from `@vercel/functions` so Vercel Fluid compute closes idle connections before an instance suspends (Neon's recommendation for Vercel).

| Command            | What it does                                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm db:generate` | Generate a migration in `drizzle/` from `src/db/schema.ts` (commit it)                                                                                                                             |
| `pnpm db:migrate`  | Apply migrations to Neon when `DATABASE_URL` is set (over `DATABASE_URL_UNPOOLED`, the direct URL, when that is set too), otherwise to the local PGlite at `PGLITE_DATA_DIR` (default `./.pglite`) |

Both commands run drizzle-kit through `scripts/drizzle-kit.mjs`, which loads `.env*` with Next's own loader (`@next/env` `loadEnvConfig`, as `next dev` does) before drizzle-kit starts. So `DATABASE_URL` and `PGLITE_DATA_DIR` resolve exactly as in the app: `.env.development.local`, then `.env.local`, `.env.development`, `.env`, and a value exported in the shell wins over all of them. Don't run bare `drizzle-kit`: it reads `.env` ahead of `.env.local`, so `drizzle.config.ts` refuses to load outside that script. For other drizzle-kit commands, use `node scripts/drizzle-kit.mjs <command>`.

`drizzle/0001_kid_has_manager.sql` is hand-written (`pnpm db:generate --custom`): a deferred trigger that keeps every kid profile managed by at least one adult. It locks the kid's `members` row before checking, so concurrent removals of a kid's managers are serialized and the last one is rejected. Tests use `createTestDb()` (`src/db/pglite.ts`) for a fresh migrated database. PGlite has a single connection, so the two-session tests in `src/db/kid-managers.postgres.test.ts` need a real Postgres server: they run when `TEST_POSTGRES_URL` names a role that may `CREATE DATABASE` (CI provides one; locally they are skipped when it's unset), e.g. `TEST_POSTGRES_URL=postgres://postgres@localhost:5432/postgres pnpm test src/db`.

Read claims only through `claimsVisibleTo` (`src/db/claims.ts`), which hides them from the list owner (see Claims below). Outside `src/db/**` and `src/claims/**`, ESLint rejects static imports and re-exports of the `claims` table from the schema module (named or `import * as`, by `@/db/schema` or a relative path, with or without a file extension) in any `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts` or `.cts` file. It does not see dynamic `import()` or `require()`.

First e2e run needs a browser: `pnpm exec playwright install chromium`.

E2E never reuses a running server by default: if something already listens on the e2e port, Playwright errors instead of testing stale code (free the port or set `E2E_PORT`). To deliberately reuse a server you started yourself, set `E2E_REUSE_SERVER=1`; you are then responsible for it serving the current build.

The app name is a placeholder that lives only in `src/config/app.ts` (`APP_NAME`). Copy `.env.example` to `.env.local` for local secrets.

## Auth

Auth.js v5 (`next-auth`) with Google sign-in and database sessions (a `sessions` row; the cookie holds only an opaque token). Config is `src/auth/config.ts`. We store only the Google account id (`accounts.provider_account_id`) and the profile's name, email and image (`users`); OAuth tokens are dropped before they reach the database (`src/auth/adapter.ts`).

- Ask "who is signed in" only through `getCurrentUser()` and "who am I in this family" only through `getCurrentMember(familyId)` (`src/auth/current.ts`, server-only). Both read the session at request time and return `null` when signed out or not a member. Nothing takes a user id from the client.
- `src/proxy.ts` sends visitors with no session cookie to `/sign-in` (except `/sign-in`, `/join/*`, `/dev/*`, `/api/auth/*` and static files). It is an optimistic check that never touches the database; pages still call `getCurrentUser()`.
- Env: `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (see `.env.example`). Google redirect URI: `<origin>/api/auth/callback/google`.
- Test-only sign-in: with `AUTH_TEST_MODE=1` and `NODE_ENV` not `production`, `/sign-in` also offers a form that signs in any `@example.test` user without Google. It can never be on in a production build or server (`src/auth/test-mode.ts`, unit-tested), and a production build or `next start` with `AUTH_TEST_MODE` set refuses to start (`src/env.ts`). `pnpm test:e2e` runs a second server, `next dev` with test mode on port 3101 (`E2E_TEST_AUTH_PORT`), for the specs that sign in.

## Environment and deploy

`src/env.ts` checks the environment from `next.config.ts`, so `next build`, `next start` and `next dev` stop with a message that names every bad variable (never its value). A Vercel production deploy (`VERCEL_ENV=production`) must have `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`, and must not have `GIFT_DEV_UI`. Any production build refuses `AUTH_TEST_MODE`. Local dev, tests and CI need none of them.

Production runs on Vercel and Neon. [docs/deploy.md](docs/deploy.md) is the setup checklist. Vercel builds with `scripts/vercel-build.mjs` (`vercel.json`): `next build`, then on a production deploy only, `pnpm db:migrate` over Neon's direct connection (`DATABASE_URL_UNPOOLED`). Preview deploys never migrate.

## Families and invites

`src/family/`: `store.ts` holds the membership rules on any database handle; `actions.ts` (server actions) and `queries.ts` (page reads) are the session-facing shell. Every action parses its form fields with zod (`input.ts`), and every family-scoped read or write checks `getCurrentMember(familyId)` and 404s for non-members.

- M1 allows one family per signed-in user. Create family and join take a per-user transaction lock, so double submits and racing tabs end in one membership with one list.
- Each family has one working invite link (`/join/<token>`, 256 random bits). "Reset link" (`/settings`) revokes it and issues a new one under a lock on the family row; a join holds a share lock on its invite row, so it either finishes before a reset or sees the link revoked. Revoked, unknown and malformed tokens all show the same page, which names no family.
- `src/family/family.postgres.test.ts` covers those races on a real Postgres server (`TEST_POSTGRES_URL`, as above).

## My list (wishes)

`src/items/`: `input.ts` holds `itemInput`, the one zod schema for a wish, used by both the editor form (`src/app/my-list/ItemForm.tsx`, for instant inline errors) and the server actions (`actions.ts`, the check that counts). Links must be http(s) and are stored normalized (a bare `rei.com/x` gets `https://`); prices are typed in dollars and stored as integer `priceCents`, parsed without floating point.

- Every mutation takes the actor from the session (`editor.ts`), loads the target list from the database (the item's own list, or the actor's for an add) and asks `canEditList(actor, list)` (`can-edit-list.ts`) before writing. Anything else is a 404. A client-sent item id only names the target.
- `canEditList` allows the list's owner, or the adult who manages the kid that owns it (a `kid_managers` row in the same family). It is the one check for every list mutation.
- `/my-list` reads its wishes through `getListView` (as the list's owner), so it gets the owner's claim-free view (see Claims below). The kid editor reads only wishes.

## Kids

`src/kids/`: kids don't sign in. A kid is a `members` row of kind `kid` with no `userId`, one `kid_managers` link to the adult who added them, and their own list, created in one transaction (`store.ts` `addKid`). M1 has one manager per kid; co-managers and handing a kid to another adult are on the Later list (#15).

- `/kids` ("Kids I manage") adds, renames and removes kids. "Edit {kid}'s list" opens `/members/[memberId]/edit`, which is the My list editor on the kid's list; adds there name the kid (`kidId`) and `canEditList` decides.
- Every kids action takes the adult from the session, parses its fields with zod (`input.ts`) and only matches a kid that adult manages, in their family; anything else (an adult, someone else's kid, another family) is a 404 and changes nothing.
- Removing a kid is one `DELETE` of the kid's `members` row, after a confirm. Foreign-key cascades delete their list, its items, any claims on those items and the manager link inside that statement, so it all goes or none of it does. It can't be undone.

## Claims

`src/claims/`: "I'll get this". Everyone in a family sees who is getting each wish, except the wish's owner, whose browser never receives anything about claims: not in the HTML, the RSC payload or an action response.

- Every list render goes through `getListView` (`src/lists/listView.ts`), which reads claims only through `claimsVisibleTo` and passes the list to `redactForViewer` (`src/claims/redaction.ts`), the one redaction step. The owner gets an `OwnerListView`, whose type has no claim field and whose items carry no claim key at all; anyone else gets a `ViewerListView` with `claim: { byMe, claimerName } | null` per wish. A kid never signs in, so the adults who manage a kid see claims on the kid's list like everyone else.
- `claimItem` / `unclaimItem` (`actions.ts`, rules in `store.ts`) take the actor from the session. You can't claim your own wish; a manager may claim their kid's (parents buy for their kids); only the claimer can unclaim. Results are `{ ok: true }` or `{ ok: false, reason }` and never name a claimer; an owner always gets `own_item` for their own wish, whether or not it is claimed.
- The `claims_item_unique` constraint decides races: the insert does nothing on conflict, so of any number of concurrent claims exactly one lands and the rest get `already_claimed` (`src/claims/claims.postgres.test.ts` runs it on a real server).
- No list read is cached (`"use cache"`): list pages read the session, so they render per request inside Suspense and only the claim-free shell is prerendered. `e2e/claim-redaction.spec.ts` records every HTML, RSC and action response the owner receives and checks none carries the claim.

## Design system

Tokens live in `src/ui/theme.css` (from design brief #1); components in `src/ui/`. Tailwind's default palette, radii and shadows are cleared, so only the tokens exist. Run `pnpm dev` and open `/dev/ui` for a gallery of every component and state, and `/dev/ui/list` for a member list built from the same fake data. Add `?season=off` to turn the Christmas layer off. The `/dev` pages 404 in production builds unless `GIFT_DEV_UI=1` is set at build time (the e2e suite sets it).
