# Under Wraps

A gift-giving app for large families. Everyone keeps a wishlist, family members claim what they will buy, and the person who owns the list never sees who claimed what. Each wish takes one claim at most, so two people never buy the same gift, and the surprise survives.

**Live demo:** [underwraps-family.vercel.app](https://underwraps-family.vercel.app). Sign in with Google; it starts empty, so create a family or join one with an invite link. To deploy your own copy, follow [docs/deploy.md](docs/deploy.md).

<p>
  <img src="docs/screenshots/family-home-390.png" width="250" alt="Phone view of the family home for the fictional Marigold family: a You're getting 2 gifts card with a shopping list button, Opal's own list, a row for each of the other five grown-ups and the three kids, with wish counts and Yours badges, and a Get invite link button." />
  <img src="docs/screenshots/member-list-390.png" width="250" alt="Phone view of Basil Marigold's list: three wishes wrapped in cloth. One tile says Yours, another says Rowan has it, and the page ends with Also bought, not on the list." />
  <img src="docs/screenshots/my-list-owner-390.png" width="250" alt="Phone view of Opal Marigold's own list: three wishes wrapped in her cloth and no sign of the two that family members have already claimed." />
</p>

Every screenshot is the app running on the demo seed (`pnpm db:seed`), a fictional family, signed in as Opal Marigold. On her own list (right) nothing says that Basil and Hazel have each claimed one of her wishes. `node scripts/demo-screenshots.mjs` regenerates them.

![Laptop view of Basil Marigold's list with claims visible to Opal.](docs/screenshots/member-list-1440.png)

## The problem

A big family shares a group chat and a holiday. Someone says "I'll get the kettle", and two people buy the kettle anyway, or the list's owner reads the thread and learns who bought what. Under Wraps replaces the thread with one list per person:

- Everyone in the family sees each wish and who is getting it. Two people can't claim the same wish.
- The wish's owner never learns whether a wish is claimed, or by whom.
- Kids have lists but no accounts. An adult manages each kid's list and sees claims on it.

## Features

- Google sign-in (Auth.js, database sessions). The app stores only the Google account id, name, email and photo.
- One invite link per family (`/join/<token>`), with a reset that revokes the old link.
- Wishes with a link, price, note, picture and a "top wish" flag. Pasting a product link fills in the name, price and picture.
- Bulk import: paste a list of links, review each looked-up draft, add or discard it. Share a link from a phone straight into a new wish (Android share target; an iPhone Shortcut at `/help/share`).
- Claim, unclaim and mark bought. Group gifts: the claimer opens a gift to chip-in and others join (who's in, no amounts).
- A shopping list (`/shopping`) of the wishes you claimed, the group gifts you joined and the off-list gifts you recorded, with bought state and totals.
- Off-list gifts: record a present you bought that isn't on their wishlist, so others can avoid buying the same thing. The person it's for never sees it.
- Kid profiles run by their manager; leaving a family, and removing a member (the family's creator only).
- A limit of 35 families started without approval, with a waitlist after that. Joining a family by invite link is never capped.
- Phone-first design, tested at 390×844 and 1440×900.

### Off-list gifts

Another family member's page ends with **Also bought, not on the list**: presents someone already got them that aren't on their wishlist. Press **I bought something that isn’t on the list** to record one: what you got, and optionally a link and a note. The other adults in the family, a kid's managers included, see it on that person's page with who bought it; only the giver can edit or remove it. The person it's for never sees these: the server never sends them to that person's browser. The giver's own entries also appear on their shopping list, under the person they're for and marked **Not on the list**, where the giver can add, edit or remove them too; nobody else's entries show there, and they don't change what you're getting or what you've spent. An entry is deleted when its giver or its recipient leaves or is removed from the family, and when the family is deleted.

### Family cap and waitlist

People who are neither in a family nor on the waitlist can start one while fewer than 35 exist (`FAMILY_CAP` in `src/family/cap.ts`; every family counts). Once 35 exist, submitting the **Create family** form puts the person on the waitlist, and their home page says "You're on the waitlist" instead of showing the form. It stays that way until the app's operator approves them or they join a family by invite link; another family being deleted does not change it. The app sends no email or notification. Once approved, they see the form the next time they load the home page and can start one family, whatever the count, so approvals can take the total above 35. Joining a family by invite link is never capped, on the waitlist or not.

To approve someone, run `pnpm waitlist --production --list` first and check its `Connected:` line, then `pnpm waitlist --production --approve <email> --fingerprint <fingerprint>` with the fingerprint the list printed. [docs/deploy.md](docs/deploy.md#family-cap-and-waitlist) has the full steps.

## Stack

| Layer      | Choice                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------- |
| App        | Next.js 16 (App Router, Cache Components), React 19, TypeScript (strict)                     |
| Styling    | Tailwind CSS 4 over a token file (`src/ui/theme.css`); Tailwind's default palette is cleared |
| Data       | Postgres through Drizzle ORM: Neon in production, [PGlite](https://pglite.dev) locally       |
| Auth       | Auth.js v5 (`next-auth`), Google provider, database sessions                                 |
| Validation | zod 4 for form fields, route ids and the environment (`src/env.ts`)                          |
| Tests      | Vitest, Testing Library, Playwright (Chromium), axe-core                                     |
| Hosting    | Vercel (Fluid compute) and Neon; GitHub Actions CI                                           |

## Architecture

### Data model

The database enforces the rules that matter, so no code path can break them. Composite foreign keys keep a claim's claimer an adult in the wish's family and a kid's manager an adult in the kid's family; a check stops anyone claiming their own wish (`claims_not_own_item`); a unique constraint allows one claim per wish (`claims_item_unique`); and a deferred trigger (`drizzle/0001_kid_has_manager.sql`) rejects any change that leaves a kid without a manager. The schema is `src/db/schema.ts`.

```mermaid
erDiagram
    users |o--o{ members : "an adult has one, a kid none"
    families ||--o{ members : "has"
    families ||--o{ invites : "one unrevoked at a time"
    members |o--o| families : "created, an adult"
    members ||--o{ invites : "created, an adult"
    members ||--o| lists : "owns at most one"
    members ||--o{ kid_managers : "manages / is managed"
    lists ||--o{ items : "holds"
    items ||--o| claims : "at most one"
    members ||--o{ claims : "claims as an adult"
    claims ||--o{ claim_contributors : "group gift"
    members ||--o{ claim_contributors : "chips in"
    lists ||--o{ wish_drafts : "imported, awaiting approval"
    members ||--o{ off_list_gifts : "gives, as an adult"
    members ||--o{ off_list_gifts : "receives, never sees"
    users ||--o| waitlist_entries : "at most one"
```

The diagram leaves out Auth.js's `accounts` and `sessions` tables and the per-user rate-limit counters (`link_preview_counters`, `link_import_counters`).

Every write inside a family first locks that family's row (`src/family/lock.ts`): ordinary writes such as claims and wish edits take it `FOR SHARE` and never wait on each other; membership changes (join, leave, remove, kids, invites) take it `FOR NO KEY UPDATE`, which waits for those ordinary writes, other membership changes and the family's deletion, but not plain reads, so a membership change runs alone among the family's writes. Tests run the races on a real Postgres server (`src/family/interleavings.postgres.test.ts`, `src/claims/group.postgres.test.ts`).

### Request flow

`src/proxy.ts` runs first: with no session cookie on a protected path it redirects to `/sign-in`, and on `/members/[memberId]` it checks the session and membership in the database (`memberPage`) before rendering starts. Family wishlist pages (`/my-list` and `/members/[memberId]`) then build their data through one function, `getListView` (`src/lists/listView.ts`):

```mermaid
sequenceDiagram
    participant B as Browser
    participant X as proxy.ts
    participant P as Page or server action
    participant L as getListView
    participant D as Postgres

    B->>X: request
    alt no session, or not in this family
        X-->>B: redirect to /sign-in, or 404
    else allowed
        X->>P: continue
        P->>L: getListView(db, viewer, memberId)
        L->>D: the list's wishes
        L->>D: claimsVisibleTo(viewer, owner)
        Note over L: redactForViewer runs here, on the server,<br/>before anything is rendered or serialized
        L-->>P: OwnerListView (no claim key) or ViewerListView
        P-->>B: HTML or RSC payload built from that object only
    end
```

The managed-kid editor (`/members/[memberId]/edit`) reads wishes through `itemsOnList` (`src/items/store.ts`), which selects no claim fields at all.

## Claim redaction design

### Threat model

The list's owner is a legitimate user with a browser. They can open developer tools and read the page HTML, the RSC payload Next.js streams on navigation, and every server action's response. Nothing in any of those may tell the owner whether a wish of theirs is claimed, or by whom. The model covers a curious owner, not a compromised server or database.

### How it works

Hiding a claim in the UI (a CSS class, a conditional in a client component) still ships it to the browser, because the RSC payload serializes every prop that reaches a client component. So claims are removed on the server, before any response is built, in two independent layers:

- **SQL filter.** `claimsVisibleTo` (`src/db/claims.ts`) returns nothing when the viewer owns the list or belongs to another family. Bought state and group-gift contributors are claim data and come only with the claims it returns.
- **Redaction step.** `redactForViewer` (`src/claims/redaction.ts`) gives the owner an `OwnerListView` that rebuilds each wish from its own fields, so no claim key exists on it even if claims were loaded. Everyone else gets a `ViewerListView` with a `claim` (claimer name, bought, group gift) or `null` per wish; who's in a group gift goes only to the people in it.
- **Types and lint.** `OwnerListView` has no claim field, so rendering code can't read one. ESLint rejects importing the `claims` and `claimContributors` tables outside `src/db/` and `src/claims/` (it does not see dynamic `import()`).
- **Quiet actions.** Claim actions return `{ ok: true }` or `{ ok: false, reason }`, never a claimer; an owner acting on their own wish always gets `own_item`.
- **No cached list reads.** List pages read the session and render per request; only the claim-free shell is prerendered.

### How the tests prove it

- `src/claims/redaction.test.ts` checks the owner view has no key matching `/claim/i`, no claimer or contributor name and nothing about bought state or chip-in, including when claims were loaded for the owner. `src/db/claims.test.ts` covers the SQL filter.
- `e2e/claim-redaction.spec.ts` signs in as three people and records every HTML, RSC and server action response the owner's browser receives across a full load, client navigations and an edit; none may carry the claim's id, a claimer or contributor name, or bought or group-gift data.
- **Mutation check.** `pnpm test:redaction-mutants` copies the tree to a temp folder, then breaks each layer in turn (the SQL filter, the claim counts, the owner view, and both layers at once) and requires the redaction suites to fail on every mutant, with the expected assertions, while the unmutated control passes. It runs on PGlite only, and `pnpm test` runs it too (`scripts/redaction-mutation.test.ts`), so CI catches a test that stops guarding redaction.
- `pnpm verify` step 15, `owner-view-no-claims`, repeats the owner check in a real browser.

## How verification works

- **Unit and integration tests (Vitest).** `pnpm test` runs `src/**/*.test.ts(x)`, `scripts/**/*.test.ts`, `e2e/**/*.test.ts`, `verify/**/*.test.ts` and `next.config.test.ts`. Database tests use a fresh in-memory PGlite with the real migrations. Multi-connection races live in `*.postgres.test.ts` files, which run when `TEST_POSTGRES_URL` names a Postgres server where the role may create databases, and skip otherwise.

<!-- rule: e2e-ports = 3100-3103 -->

- **End-to-end tests (Playwright).** `pnpm test:e2e` builds the app and runs `next start` on port 3100, a second `next start` of the same build on port 3102 with seeded signed-in families, a third on port 3103 seeded to the family cap, and a `next dev` server on port 3101 with the test-only sign-in (which can never exist in a production build). `E2E_PORT` sets the first; the others default to `E2E_PORT` +1, +2 and +3 unless `E2E_TEST_AUTH_PORT`, `E2E_PROD_SESSIONS_PORT` or `E2E_CAP_PORT` sets them. Every spec runs at phone (390×844) and laptop (1440×900) sizes against a fresh PGlite database.

<!-- rule: ui-verify-surface = local -->

<!-- rule: verify-port = 3200 -->

<!-- rule: checks-use-disposable-data = local -->

- **`pnpm verify`.** Drives the main journey (28 steps, listed in `verify/manifest.ts`) as fake users in a real Chromium at both sizes, on its own `next dev` (`VERIFY_PORT`, default 3200) and a disposable database. It writes a screenshot per step to `verification-artifacts/<timestamp>/` and exits non-zero naming the failing step.
- **CI.** GitHub Actions runs Lint, Typecheck, Unit tests (with a `postgres:17` service, so the real-Postgres tests run) and E2E on every pull request and push to `main`; all four are required. `pnpm verify` runs on pushes to `main` as an advisory job.

## Local setup

Requires Node 22 (22.13 or later; `.nvmrc`) and pnpm (pinned in `package.json`).

1. Install dependencies: `pnpm install`.
2. Create `.env.local` with a local database, the fake-user sign-in and a throwaway secret:

   ```sh
   PGLITE_DATA_DIR=./.pglite
   AUTH_TEST_MODE=1
   AUTH_SECRET=any-long-random-string
   ```

   With no `DATABASE_URL`, the app uses PGlite, an in-process Postgres, so you need no database server. `AUTH_TEST_MODE=1` adds a form to `/sign-in` that signs in fake users without Google. For Google sign-in instead, set `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` (see `.env.example`).

3. Load the demo family: `pnpm db:seed`.
4. Start the app: `pnpm dev`, then open `http://localhost:3000`.
5. On `/sign-in`, use the test form as `opal.marigold@example.com` (or basil, juniper, hazel, rowan or clementine, as `<name>.marigold@example.com`).

Stop `pnpm dev` before running `pnpm db:seed` again: two processes on one PGlite folder can corrupt it.

| Command                 | What it does                                                          |
| ----------------------- | --------------------------------------------------------------------- |
| `pnpm check`            | Lint, format check, typecheck and unit tests                          |
| `pnpm test:e2e`         | Playwright suite (first run: `pnpm exec playwright install chromium`) |
| `pnpm verify`           | The 28-step journey in a real browser                                 |
| `pnpm gate <ref>`       | CI's checks on one commit, in a worktree under `F:\gate\UnderWraps`   |
| `pnpm db:generate`      | Generate a migration in `drizzle/` from `src/db/schema.ts`            |
| `pnpm db:migrate`       | Apply migrations (Neon when `DATABASE_URL` is set, else PGlite)       |
| `pnpm smoke:prod <url>` | Read-only checks that a deployed URL is a production build            |

### Demo data

`pnpm db:seed` builds the fictional Marigold family (`src/seed/data.ts`): six adults, three kids with managers, 22 wishes with `https://example.com/...` links and eight claims. Every email ends in `@example.com`, a reserved domain that can't receive mail.

- It goes through the app's own store functions, zod schemas and migrations, so the database rules apply to it.
- It seeds only an empty database, in one transaction, so a run leaves the full demo or nothing. A rerun on an already-seeded demo writes nothing; any other data makes it refuse. To start over, point `PGLITE_DATA_DIR` at a new folder.
- It refuses to run with `NODE_ENV=production` unless `SEED_DEMO=1` is set.

## Deploy your own

<!-- rule: preview-migrations = never -->

<!-- rule: preview-database = production-url-never -->

Production runs on Vercel and Neon. [docs/deploy.md](docs/deploy.md) walks through the database, the Google OAuth client, secrets, environment variables, the first deploy, live checks and rollback. Every production deploy applies pending migrations before the new code goes live; preview deploys never migrate and never receive the production database.
