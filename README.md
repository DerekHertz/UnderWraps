# Under Wraps

A gift-giving app for large families. Everyone keeps a wishlist, family members claim what they will buy, and the person who owns the list never sees who claimed what. Each wish takes one claim at most, so two people never sign up for the same gift, and the surprise survives.

The name lives in one constant (`APP_NAME` in `src/config/app.ts`). Every app icon is drawn from one file, `src/brand/icon.svg` (a placeholder "UW" until the redesign picks the final mark); `pnpm brand:icons` rewrites the favicon, iOS and manifest icons from it. The product brief is in [PRODUCT.md](PRODUCT.md). The repo, package and Vercel project keep their original names.

**Live demo:** [gift-app-tan.vercel.app](https://gift-app-tan.vercel.app) (sign in with Google; it starts empty, so create a family or join one with an invite link). To deploy your own copy, follow [docs/deploy.md](docs/deploy.md).

<p>
  <img src="docs/screenshots/family-home-390.png" width="250" alt="Phone view of the family home for the fictional Marigold family: a card for each of the six adults and three kids, with wish counts, and an invite link." />
  <img src="docs/screenshots/member-list-390.png" width="250" alt="Phone view of Basil Marigold's list: gift tiles wrapped in cloth. One tile says Claimed by you, another says Rowan Marigold is getting it." />
  <img src="docs/screenshots/my-list-owner-390.png" width="250" alt="Phone view of Opal Marigold's own list: three wishes with edit and remove buttons and no sign of the two that family members have already claimed." />
</p>

## Screenshots

Every image is the app running on the demo seed (`pnpm db:seed`), a fictional family with no real names, emails or wishes. The phone shots use a 390px viewport (saved at 2× scale), the laptop shots a 1440px one. The images below are signed in as Opal Marigold.

| Screen                | What it shows                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| Family home           | Everyone in the family, kids marked with who manages them, and the invite link.                             |
| Basil's list, as Opal | Wishes as wrapped gifts. Opal claimed the skillet. Rowan claimed the kneeler, and Opal can see that.        |
| Opal's own list       | Opal's three wishes. Basil and Hazel have each claimed one of them. Nothing on the page, or in it, says so. |

**Laptop, 1440px**

![Laptop view of the Marigold family home.](docs/screenshots/family-home-1440.png)

![Laptop view of Basil Marigold's list with claims visible to Opal.](docs/screenshots/member-list-1440.png)

![Laptop view of Opal's own list. It shows no claims.](docs/screenshots/my-list-owner-1440.png)

`node scripts/demo-screenshots.mjs` regenerates them from a seeded local dev server. Its header lists the steps.

## The problem

A big family shares a group chat and a holiday. Wishlists get posted, someone says "I'll get the kettle", and then two people buy the kettle anyway. Or the list's owner reads the thread and learns who bought what. Remote relatives coordinate with the chat history.

This app replaces the chat history with one list per person:

- Anyone in the family sees each wish and who is getting it. Two people can't claim the same wish.
- The wish's owner never learns whether a wish is claimed or by whom.
- Kids have lists but no accounts. An adult manages each kid's list, and the managers see claims on it.

## Features

- Google sign-in through Auth.js, with database sessions. The app stores only your Google account id, name, email and photo.
- Create a family and share one invite link (`/join/<token>`). A "Reset link" button revokes the old link and issues a new one.
- A family home with a card per person: wish count, and for kids, who manages them.
- A wishlist editor. Each wish has a title, a product link, an optional price and an optional note. Links must be http or https.
- Many wishes at once: paste a list of links from anywhere, check each looked-up draft (name, price, picture, note, top wish) and add or discard it. Share a link from a phone straight into a new wish (Android share target; an iPhone Shortcut, set up at `/help/share`).
- "I'll get this" and "Unclaim" on other people's wishes. Only the person who claimed a wish can unclaim it. Of any number of simultaneous claims, one wins.
- Marking a claimed gift bought, and group gifts: the claimer (the organizer) can open a gift to chip-in, and other family members join or leave it. Just who's in, no amounts; money is settled outside the app. Unclaiming a bought gift, or one others chipped in on, asks first.
- My shopping list (`/shopping`): every gift you're getting, grouped by person, with a bought switch and totals (claimed, bought, spent from known prices). Group gifts are listed but kept out of spent. It's linked from the family home, the account page and a claimed gift's detail; the phone header has no room for a sixth item.
- Kid profiles. An adult adds a kid, edits the kid's list, claims on it like anyone else, and can remove the kid, which deletes their list and its claims.
- Leave a family from Account, and, for the family's creator, remove another adult from their page. Either deletes that person's list and frees the gifts they claimed. The last adult leaving deletes the whole family after typing its name.
- A design built for phones first. The e2e suite runs every spec at 390×844 and 1440×900.

M1 limits: one family per signed-in user, one manager per kid. The Later list is in [#15](https://github.com/DerekHertz/gift-app/issues/15).

## Stack

| Layer      | Choice                                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| App        | Next.js 16 (App Router, Cache Components), React 19, TypeScript in strict mode                                                                     |
| Styling    | Tailwind CSS 4 over a token file (`src/ui/theme.css`); Tailwind's default palette is cleared                                                       |
| Data       | Postgres through Drizzle ORM: Neon whenever `DATABASE_URL` is set (a Vercel production deploy requires it), [PGlite](https://pglite.dev) otherwise |
| Auth       | Auth.js v5 (`next-auth`), Google provider, database sessions                                                                                       |
| Validation | zod 4 for form fields, route ids and the environment; explicit checks for a few inputs (`safeCallbackPath`, `isTestEmail`)                         |
| Tests      | Vitest, Testing Library, Playwright (Chromium), axe-core                                                                                           |
| Tooling    | pnpm, ESLint, Prettier, GitHub Actions                                                                                                             |

## Architecture

### Data model

The database enforces the rules that matter, so no code path can break them. Composite foreign keys carry the family and the member kind: a claim's claimer is an adult in the item's family, a kid's manager is an adult in the kid's family, and an item can't be claimed by its own owner (`claims_not_own_item`). A deferred trigger (`drizzle/0001_kid_has_manager.sql`) rejects any change that leaves a kid with no manager. An adult member has exactly one user and a kid has none (`members_kind_matches_user`). A member has at most one list (`lists_member_unique`); the transactions that create an adult or a kid create their list with them.

```mermaid
erDiagram
    users ||--o{ sessions : "has"
    users ||--o{ accounts : "has"
    users |o--o{ members : "an adult has one, a kid none"
    families ||--o{ members : "has"
    families |o--o| members : "created by (an adult)"
    families ||--o{ invites : "one unrevoked at a time"
    members ||--o| lists : "owns at most one"
    members ||--o{ kid_managers : "is the kid"
    members ||--o{ kid_managers : "is the manager"
    members ||--o{ claims : "claims as an adult"
    lists ||--o{ items : "holds"
    items ||--o| claims : "at most one"
    claims ||--o{ claim_contributors : "group gift"
    members ||--o{ claim_contributors : "chips in"

    members {
        uuid id PK
        uuid family_id FK
        enum kind "adult or kid"
        text user_id "set for adults, null for kids"
        text display_name
    }
    items {
        uuid id PK
        uuid list_id FK
        text title
        text url "http or https"
        int price_cents "null when no price"
        bigint seq "list order"
    }
    claims {
        uuid id PK
        uuid item_id FK "unique: one claim per item"
        uuid claimer_member_id FK "an adult, never the owner: the organizer"
        timestamptz bought_at "null until bought"
        bool chip_in_open
    }
    claim_contributors {
        uuid claim_id FK "with the claim's family, owner and organizer"
        uuid member_id FK "an adult, never the owner or organizer"
    }
```

### Request flow

The proxy runs first. With no session cookie on a protected path it sends you to `/sign-in`. On `/members/[memberId]` it also calls `memberPage`, which answers 404 for a malformed member id before it reads the session, then reads the session and your membership from the database and can redirect you to `/sign-in` or `/my-list`, or answer 404, before the page starts rendering.

Claims rendered on family wishlist pages come only through `getListView` (`src/lists/listView.ts`), which `/my-list` and `/members/[memberId]` use. It reads claims only through `claimsVisibleTo`, then `redactForViewer` builds the one object the page renders, as HTML, an RSC payload or the re-render after a server action. The managed-kid editor (`/members/[memberId]/edit`) is the one list page that skips it: it reads wishes through `itemsOnList` (`src/items/store.ts`), which selects only wish fields (`id`, `title`, `url`, `priceCents`, `note`) and no claims. Its viewer is the kid's manager, who may see claims on the kid's list anyway.

```mermaid
sequenceDiagram
    participant B as Browser
    participant X as proxy.ts
    participant P as Page or server action
    participant L as getListView
    participant D as Postgres

    B->>X: request
    alt no session cookie, on a protected path
        X-->>B: redirect to /sign-in
    else /members/[memberId], refused by memberPage
        X->>D: memberPage: id shape, then session, then membership
        X-->>B: 404 (malformed id, or not in your family)<br/>or redirect to /sign-in (no session row)<br/>or redirect to /my-list (your own id)
    else /members/[memberId]/edit, the kid editor
        X->>P: continue
        P->>D: itemsOnList: wish fields only, no claims
    else /my-list, or /members/[memberId] allowed by memberPage
        X->>P: continue
        P->>D: session cookie to viewer
        P->>L: getListView(db, viewer, memberId)
        L->>D: the list's wishes
        L->>D: claimsVisibleTo(viewer, owner)
        Note over L: redactForViewer(list, viewer) runs here, on the server,<br/>before anything is rendered or serialized
        L-->>P: OwnerListView (no claim key) or ViewerListView
        P-->>B: HTML or RSC payload built from that object only
    end
```

## Claim redaction design

### Threat model

The list's owner is a legitimate user with a browser. They can open developer tools and read the page's HTML, the RSC payload that Next.js streams on navigation, and the response of every server action. The goal: nothing in any of those tells the owner whether a wish of theirs is claimed, or by whom. It covers a curious owner, not a compromised server or database.

The guarantee is about claims rendered on family wishlist pages (`/my-list` and `/members/[memberId]`). Two other responses carry claim facts. Claim actions return outcomes such as `already_claimed` to the person acting; an owner acting on their own wish always gets `own_item`. The test-only `/test/my-claims` page (dev test mode only, unavailable in production) shows the signed-in claimer their own claim ids, for `e2e/claim-redaction.spec.ts`.

### Why the server does it

Hiding a claim in the UI (a CSS class, a conditional in a client component) still ships the claim to the browser. The RSC payload serializes the props that reach client components, so a hidden value is still readable. The only safe place to remove a claim is before the data is built into a response. Here that is one function, `redactForViewer` (`src/claims/redaction.ts`), and every claim a family wishlist page renders has passed through it. The kid editor renders a list without it, but loads no claims (see [Request flow](#request-flow)).

### How it works

- **One read path.** `claimsVisibleTo` (`src/db/claims.ts`) filters in SQL: it returns nothing when the viewer owns the list or belongs to a different family. Bought state and contributors are claim data and come only with the claims it returns.
- **One redaction step.** `redactForViewer` gives the owner an `OwnerListView`. It rebuilds each wish from its own fields (`id`, `title`, `url`, `priceCents`, `note`), so no claim key exists on the object, even if claims were loaded for it. Everyone else gets a `ViewerListView` where each wish has `claim: { byMe, claimerName, bought, group } | null`. A group gift says whether it's open, how many are in and whether you are; who's in goes only to the people in it. No claimer's or contributor's id is ever sent.
- **Types keep the views apart.** `OwnerListView` has no claim field, so code that renders it can't read one. TypeScript doesn't reject extra keys spread into an owner item, so the runtime tests carry the weight too.
- **No side door to the table.** ESLint rejects importing the `claims` and `claimContributors` tables from the schema module anywhere outside `src/db/` and `src/claims/`. It does not see dynamic `import()` or `require()`.
- **Action results say little.** Every claim action (claim, unclaim, bought, chip-in open or closed, chip in, leave) returns `{ ok: true }` or `{ ok: false, reason }`, never a claimer or contributor. An owner acting on their own wish gets `own_item` whatever its claim looks like, and their page isn't re-rendered into the response.
- **No list read is cached.** List pages read the session, so they render per request. Only the claim-free shell is prerendered.

A kid never signs in, so a kid's list is never viewed by its owner. The adults who manage a kid see claims on it like everyone else, and may claim, organize or chip in on their kid's wishes.

### Group gifts and their races

There is still one claim per wish; a group gift is that claim plus `claim_contributors` rows. The database keeps a contributor in the item's family and away from the owner and the organizer (composite FK onto the claim, two checks), and drops their rows with the claim or with the member. Each claim action is one transaction that first takes the family row FOR SHARE (the ordinary "write" mode of `src/family/lock.ts`, through `asFamilyAdult`) and rechecks under it that the actor is still in the family, then locks exactly one claim row: chip in and leave share-lock it, unclaim takes it for update, and bought or open/close update it. So a chip-in never lands in a closed or unclaimed gift, and an unclaim that asks for confirmation counted everyone who was in. Leaving, removal and the last adult deleting the family lock the family row more strongly, so a claim write either finishes first or waits and then finds the actor gone; they can't deadlock. `src/claims/group.postgres.test.ts` runs the races on a real Postgres server.

### How the tests prove it

- `src/claims/redaction.test.ts` checks that the owner view has no key matching `/claim/i` and no claimer name in its JSON, including when claims were loaded for the owner, and (#52) no key or string about bought state, chip-in or contributors, with no contributor's name.
- `src/db/claims.test.ts` and `src/claims/claims.test.ts` cover the SQL filter, the `own_item` answer, and "exactly one of many concurrent claims succeeds". `src/claims/claims.postgres.test.ts` runs the race on a real Postgres server.
- `e2e/claim-redaction.spec.ts` signs in as three people. It records every HTML, RSC and server action response the owner's browser receives across a full load, client navigations and an edit, then asserts that none contains the claim's id, none matches `/claim/i` or mentions bought or a group gift, and the owner's list responses never name the claimer or a contributor. Its group-gift test runs the whole #52 flow at both sizes.
- The broken-variant check: in [#9](https://github.com/DerekHertz/gift-app/issues/9), `redactForViewer` was changed to leave a `claim` key on the owner's items, while `claimsVisibleTo` still withheld the claimer's name in SQL. Two tests in `src/claims/redaction.test.ts` failed, "owner view contains no claim fields" and "owner view stays claim-free even when claims were loaded for it", and so did the owner e2e test, which named the leaking `/my-list` response. All passed on the fix ([proof in #37](https://github.com/DerekHertz/gift-app/pull/37)).
- `pnpm verify` step 15, `owner-view-no-claims`, repeats the owner check in a real browser. Its recipe in `.claude/skills/verify-gift-app/SKILL.md` is the stronger variant: it breaks both files, so the SQL also returns the owner's claims and the redaction keeps them. The run then exits non-zero naming that step, because the owner's `/my-list` HTML names the claimer.

## How verification works

- **Unit and integration tests (Vitest).** `pnpm test` runs `src/**/*.test.ts(x)`, `scripts/**/*.test.ts` and `next.config.test.ts` (`vitest.config.mts`). Database tests use a fresh in-memory PGlite database that applies the real migrations. Multi-session behavior that PGlite can't run, such as concurrent claims and the kid-manager trigger under two connections, lives in `*.postgres.test.ts` files. They run when `TEST_POSTGRES_URL` names a Postgres server where the role may create databases, and skip otherwise.
- **End-to-end tests (Playwright).** `pnpm test:e2e` builds the app and runs it with `next start` on port 3100. A second `next dev` server on port 3101 has the test-only sign-in on, because that form can never exist in a production build. Two projects run every spec: `phone` (390×844, touch) and `laptop` (1440×900). Each run gets a fresh PGlite database in a temp folder.
- **`pnpm verify`.** One command, 28 steps, a real Chromium at both sizes, on its own `next dev` and a disposable database. It signs in, creates a family, copies the invite, joins as a second user, adds a kid and wishes, unwraps a tile, claims, marks bought and unclaims, checks the owner's view and network responses for claim, bought and group-gift data, checks that a kid's manager sees the claims, runs a group gift and both members' shopping lists, blocks a kid's only manager from leaving, has a third user join and leave, rejoin and be removed by the family's creator, imports links in bulk and reviews the drafts, shares a link into a new wish, renames the second user on their account page and signs them out. It skips some flows the e2e suite covers, such as resetting the invite link, removing a wish, and renaming or removing a kid. It writes a screenshot per step per viewport to `verification-artifacts/<timestamp>/` and exits non-zero naming the failing step.
- **CI.** GitHub Actions runs four jobs on every pull request and every push to `main`: Lint (ESLint and Prettier), Typecheck, Unit tests (against a `postgres:17` service, so the real-Postgres tests run) and E2E (Playwright, Chromium). All four are required by project policy. A fifth, Verify (non-required), runs only on pushes to `main`: it runs `pnpm verify` and uploads its screenshots as the `verification-artifacts` artifact, so run `pnpm verify` yourself before a PR. To save Actions minutes, draft PRs don't run CI until they're marked ready, and a change that only touches Markdown, `docs/` or `mockups/` skips CI, except the README, `docs/*.md` and the verify skill's docs, which tests read.

## Local setup

Requires Node 22.13 or later in the 22 line and pnpm (the version is pinned in `package.json`). `pnpm install` fails on any other Node version.

1. Install dependencies.

   ```sh
   pnpm install
   ```

2. Create `.env.local` with a local database, the fake-user sign-in and a throwaway secret.

   ```sh
   PGLITE_DATA_DIR=./.pglite
   AUTH_TEST_MODE=1
   AUTH_SECRET=any-long-random-string
   ```

   With no `DATABASE_URL`, the app uses PGlite, an in-process Postgres, so you need no database server. `AUTH_TEST_MODE=1` adds a form to `/sign-in` that signs in fake users without Google. It can't be on in a production build. To use Google sign-in instead, fill in `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` (see `.env.example`).

3. Load the demo family.

   ```sh
   pnpm db:seed
   ```

4. Start the app and open `http://localhost:3000`.

   ```sh
   pnpm dev
   ```

5. On `/sign-in`, use the test form to sign in as `opal.marigold@example.com`. Any of the six adults works: opal, basil, juniper, hazel, rowan or clementine, as `<first name>.marigold@example.com`.

Stop `pnpm dev` before you run `pnpm db:seed` again. Two processes on one PGlite directory can corrupt it.

### Demo data

`pnpm db:seed` builds the fictional Marigold family: six adults, three kids who each have a manager, 22 wishes with `https://example.com/...` links, and eight claims. Every email ends in `@example.com`, a domain reserved so that it can't receive mail. The data lives in `src/seed/data.ts`.

- It goes through the app's own store functions and zod schemas (`kidNameInput`, `itemInput`) and the real migrations, so the database rules apply to it. It writes wishes in file order, so `items.seq` matches the file.
- It runs only on a fresh database. If the database is empty, it writes the whole demo in one transaction, so a run either leaves the full demo or nothing. If the database has anything in it (any user, a seed adult who signed in first included, or any family, member, list, wish or claim), it stops with nothing written. To seed a local database you have already used, point `PGLITE_DATA_DIR` at a new folder.
- It is idempotent. If the demo family is already there, a rerun writes nothing and exits 0. It still refuses if the database also has another family, a user who isn't one of the six seed adults (an e2e `@example.test` user included), or a kid the seed doesn't define, so a demo database that real people have joined is never called seeded. It never completes or repairs a demo: if you deleted or changed demo rows, start from a new database.
- It runs in one transaction. Before it reads anything, it takes locks that make every family and membership write, and every sign-in that inserts or updates a `users` row (a first sign-in, a profile update), wait until it finishes. A returning user's session read doesn't wait. A write already under way finishes first, so the check sees it. Nobody can register, create a family or add a kid between the check and the seed's commit. A refusal or any later error rolls back the whole run. `src/seed/seed.postgres.test.ts` covers these races on a real Postgres server.
- The demo family is the row with the reserved id `DEMO_FAMILY_ID` (`src/seed/data.ts`), a fixed UUIDv5. Families the app creates get random UUIDv4 ids, which can never equal it. It never recognizes the demo family by name or members: a family someone named Marigold is just another family.
- It refuses to run when `NODE_ENV=production` unless `SEED_DEMO=1` is set.
- It targets Neon when `DATABASE_URL` is set, and otherwise PGlite at `PGLITE_DATA_DIR` (default `./.pglite`, the same default as `pnpm db:migrate`).

The test sign-in form accepts exactly a lowercase `@example.test` address (the e2e users) or one of the six seed adults' `@example.com` addresses, as submitted: case and whitespace variants are refused. It issues a session only if the user has no linked account (no `accounts` row) when the session is created. It exists only when `AUTH_TEST_MODE=1` and this is neither a production build nor `NODE_ENV=production`.

## Developer notes

Requires Node 22 (22.13+) and pnpm. Only the Node 22 line is supported (`engines.node` is `^22.13.0`; CI runs it via `.nvmrc`), and `engineStrict` makes `pnpm install` fail on any other version.

| Command                 | What it does                                                                                                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`              | Next.js dev server on `http://localhost:3000`                                                                                                                                                                                                       |
| `pnpm lint`             | ESLint (next/core-web-vitals + typescript)                                                                                                                                                                                                          |
| `pnpm format:check`     | Prettier check (`pnpm format` to fix)                                                                                                                                                                                                               |
| `pnpm typecheck`        | `next typegen && tsc --noEmit`                                                                                                                                                                                                                      |
| `pnpm test`             | Vitest unit tests (`src/**/*.test.ts(x)`, `scripts/**/*.test.ts`, `next.config.test.ts`)                                                                                                                                                            |
| `pnpm test:e2e`         | Playwright (Chromium, `phone` 390×844 + `laptop` 1440×900) runs `next build`, starts a fresh `next start` on port 3100 (`E2E_PORT`), then tests it; `pnpm e2e` is an alias                                                                          |
| `pnpm verify`           | Drives the main journey (28 steps; not invite reset, wish removal, kid rename or removal) like a real user at 390×844 and 1440×900 on its own local `next dev` with fake data; see [How verification works](#how-verification-works) and below      |
| `pnpm db:seed`          | Loads the demo family (see [Demo data](#demo-data))                                                                                                                                                                                                 |
| `pnpm smoke:prod <url>` | Read-only checks that a deployed URL is a production build: `/sign-in` and `/api/auth/providers` offer Google only, `/dev/ui` and a gallery photo under `/dev/img/` are 404s, and `/test/seed-list` signed out is a 404 or a redirect to `/sign-in` |
| `pnpm smoke:local`      | `next build` + `next start` on a free port with a throwaway PGlite database, then the same checks                                                                                                                                                   |
| `pnpm check`            | lint + format check + typecheck + unit tests                                                                                                                                                                                                        |

### Verifying by hand

`pnpm verify` proves the app works the way a user experiences it, which unit tests and the e2e suite don't. It runs against a local `next dev` with the test-only sign-in and a disposable PGlite database, never production. The port is `VERIFY_PORT` (default 3200); the first run needs `pnpm exec playwright install chromium`.

It writes one screenshot per step per viewport to `verification-artifacts/<timestamp>/{phone,laptop}/` (gitignored; each run gets its own new folder and nothing is ever deleted or overwritten), prints a PASS/FAIL/SKIP line per step, and exits non-zero naming the failing step. The agent-facing skill, with the per-feature map, is `.claude/skills/verify-gift-app/` (Claude Code finds project skills there). `pnpm test:e2e` stays the CI regression suite.

### Database

Drizzle ORM on Postgres. `getDb()` in `src/db/index.ts` picks Neon whenever `DATABASE_URL` is set, in any environment (a Vercel production deploy refuses to run without it), otherwise [PGlite](https://pglite.dev), an in-process Postgres, so tests and CI need no database secret. PGlite runs in memory, or on disk at `PGLITE_DATA_DIR`, with migrations applied on open. On Neon the app uses node-postgres (`pg`) on the pooled URL, with `attachDatabasePool` from `@vercel/functions` so Vercel Fluid compute closes idle connections before an instance suspends (Neon's recommendation for Vercel).

| Command            | What it does                                                                                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm db:generate` | Generate a migration in `drizzle/` from `src/db/schema.ts` (commit it)                                                                                                                             |
| `pnpm db:migrate`  | Apply migrations to Neon when `DATABASE_URL` is set (over `DATABASE_URL_UNPOOLED`, the direct URL, when that is set too), otherwise to the local PGlite at `PGLITE_DATA_DIR` (default `./.pglite`) |

Both commands run drizzle-kit through `scripts/drizzle-kit.mjs`, which loads `.env*` with Next's own loader (`@next/env` `loadEnvConfig`, as `next dev` does) before drizzle-kit starts. So `DATABASE_URL` and `PGLITE_DATA_DIR` resolve exactly as in the app: `.env.development.local`, then `.env.local`, `.env.development`, `.env`, and a value exported in the shell wins over all of them. Don't run bare `drizzle-kit`: it reads `.env` ahead of `.env.local`, so `drizzle.config.ts` refuses to load outside that script. For other drizzle-kit commands, use `node scripts/drizzle-kit.mjs <command>`. `pnpm db:seed` loads the environment the same way (`scripts/seed.mjs`) and runs `src/seed/cli.ts` under tsx.

`drizzle/0001_kid_has_manager.sql` is hand-written (`pnpm db:generate --custom`): a deferred trigger that keeps every kid profile managed by at least one adult. It locks the kid's `members` row before checking, so concurrent removals of a kid's managers are serialized and the last one is rejected. Tests use `createTestDb()` (`src/db/pglite.ts`) for a fresh migrated database. PGlite has a single connection, so the two-session tests in `src/db/kid-managers.postgres.test.ts` need a real Postgres server: they run when `TEST_POSTGRES_URL` names a role that may `CREATE DATABASE` (CI provides one; locally they are skipped when it's unset), e.g. `TEST_POSTGRES_URL=postgres://postgres@localhost:5432/postgres pnpm test src/db`.

Read claims only through `claimsVisibleTo` (`src/db/claims.ts`), which hides them from the list owner (see Claims below). Outside `src/db/**` and `src/claims/**`, ESLint rejects static imports and re-exports of the `claims` table from the schema module (named or `import * as`, by `@/db/schema` or a relative path, with or without a file extension) in any `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts` or `.cts` file. It does not see dynamic `import()` or `require()`.

First e2e run needs a browser: `pnpm exec playwright install chromium`.

E2E never reuses a running server by default: if something already listens on the e2e port, Playwright errors instead of testing stale code (free the port or set `E2E_PORT`). To deliberately reuse a server you started yourself, set `E2E_REUSE_SERVER=1`; you are then responsible for it serving the current build.

Copy `.env.example` to `.env.local` for local secrets.

### Auth

Auth.js v5 (`next-auth`) with Google sign-in and database sessions (a `sessions` row; the cookie holds only an opaque token). Config is `src/auth/config.ts`. We store only the Google account id (`accounts.provider_account_id`) and the profile's name, email and image (`users`); OAuth tokens are dropped before they reach the database (`src/auth/adapter.ts`).

- Ask "who is signed in" only through `getCurrentUser()` and "who am I in this family" only through `getCurrentMember(familyId)` (`src/auth/current.ts`, server-only). Both read the session at request time and return `null` when signed out or not a member. Nothing takes a user id from the client.
- `src/proxy.ts` sends visitors with no session cookie to `/sign-in` (except `/sign-in`, `/join/*`, `/dev/*`, `/api/auth/*` and static files). That check is optimistic and reads no database, so pages still call `getCurrentUser()`. On `/members/[memberId]` the proxy also calls `memberPage` (`src/lists/queries.ts`), which reads the session and membership from the database and redirects to `/sign-in` or `/my-list`, or answers 404, before rendering starts. With Cache Components the page would otherwise send its prerendered shell, and a 200, first.
- Env: `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (see `.env.example`). Google redirect URI: `<origin>/api/auth/callback/google`.
- Test-only sign-in: with `AUTH_TEST_MODE=1` and `NODE_ENV` not `production`, `/sign-in` also offers a form that signs in, without Google, a lowercase `@example.test` address or one of the six demo-seed adults (`<name>.marigold@example.com`). The address must match exactly, as submitted: no trimming or lowercasing, so case and whitespace variants are refused. It issues a session only if the user has zero `accounts` rows at session creation (`createTestSession` locks the user row, then checks, then inserts the session, in one transaction), so it can't sign in as someone who used Google. It can never be on in a production build or server (`src/auth/test-mode.ts`, unit-tested), and a production build or `next start` with `AUTH_TEST_MODE` set refuses to start (`src/env.ts`). `pnpm test:e2e` runs a second server, `next dev` with test mode on port 3101 (`E2E_TEST_AUTH_PORT`), for the specs that sign in.

### Environment and deploy

`src/env.ts` checks the environment from `next.config.ts`, so `next build`, `next start` and `next dev` stop with a message that names every bad variable (never its value). A Vercel production deploy (`VERCEL_ENV=production`) must have `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AUTH_SECRET`, `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`, and must not have `GIFT_DEV_UI`. Any production build refuses `AUTH_TEST_MODE`. Local dev, tests and CI need none of them.

Production runs on Vercel and Neon. [docs/deploy.md](docs/deploy.md) is the setup checklist. Vercel builds with `scripts/vercel-build.mjs` (`vercel.json`): `next build`, then on a production deploy only, `pnpm db:migrate` over Neon's direct connection (`DATABASE_URL_UNPOOLED`). Preview deploys never migrate.

### Families and invites

`src/family/`: `store.ts` holds the membership rules on any database handle; `actions.ts` (server actions) and `queries.ts` (page reads) are the session-facing shell. Every action parses its form fields with zod (`input.ts`), and every family-scoped read or write checks `getCurrentMember(familyId)` and 404s for non-members. Joining by invite is the exception: `joinFamily` follows the membership decision, redirecting home once you are a member and back to the invite page (which says why) for an invalid link or another family.

- M1 allows one family per signed-in user. Create family and join take a per-user transaction lock, so double submits and racing tabs end in one membership with one list.
- Each family has one working invite link (`/join/<token>`, 256 random bits). "Reset link" (`/settings`) revokes it and issues a new one. Both a reset and a join hold the family row (see the rule below), so a join either finishes before a reset or sees the link revoked. Revoked, unknown and malformed tokens all show the same page, which names no family.
- `src/family/family.postgres.test.ts` covers those races on a real Postgres server (`TEST_POSTGRES_URL`, as above).

#### Leaving and removing ([#50](https://github.com/DerekHertz/gift-app/issues/50))

- Any adult can leave (`/account`). Their `members` row goes in one `DELETE`, and the foreign-key cascades take their list, its wishes and every claim on them, the claims they made (so those wishes are open again), their manager links and the invite links they made. Left or removed people can rejoin with a current invite link, like anyone else.
- The only manager of a kid can't leave, or be removed, until another adult manages that kid or the kid is removed; the sheet names the kids. The deferred `kid_has_manager` trigger backs this up.
- The last adult leaving deletes the family and everything in it, only after typing the family's name (trimmed, any case). With another adult there by the time it runs (a stale sheet, or a join that landed meanwhile), the same submit is a plain leave, as if they had joined first.
- During a deploy, a request still on the previous release takes none of these locks. Its join inserts the new member under only `FOR KEY SHARE` on the family row, which the membership lock admits, so the last adult's count can miss it. The `DELETE` of the family therefore checks again, in its own statement after the row is held `FOR UPDATE` (which shuts out every insert into the family), that no other adult is there; if one is, the leave falls back to the plain leave. An old request can also deadlock with a leave or remove: Postgres aborts one transaction whole, and a leave or remove it aborts (`40P01`, or `40001`) re-renders the sheet with "the family changed, nothing happened", never an error page. `src/family/rollout.postgres.test.ts` runs the previous release's join (copied from `main` at `cddb663`) against the last adult leaving, paused at both of Codex's points.
- Only the family's creator removes members, and never themselves (they leave instead), a kid (their manager removes them on `/kids`) or anyone outside the family: each of those is a 404. `families.created_by_member_id` is a member, not a user, behind a composite foreign key onto `(members.id, family_id, kind = 'adult')`: the creator is always an adult in that family, and with no `ON DELETE` action, deleting the creator's member row fails unless creatorship moved first. When the creator leaves while other adults remain, the longest-standing remaining adult (`created_at`, then `id`) becomes creator in the same transaction. Migration 0007 backfills existing families by the same rule.
- **The family row is the one lock for everything inside a family** (`src/family/lock.ts`). Every write to a family's rows first locks its `families` row through `lockFamily` or `withFamilyWrite`, rechecks what it acts on with plain reads, then writes. Ordinary writes (claims, wish add, edit and delete, draft import, lookup, approve and discard, renaming a kid or yourself) take it `FOR SHARE`, so they never wait on each other. Membership changes (join, leave, remove, adding or removing a kid, manager links, invite links) take it `FOR NO KEY UPDATE`, so each runs alone in its family, and the last adult deleting the family adds `FOR UPDATE`. Beyond it, an ordinary write may lock one row (a claim write its claim, a draft write its list); only create and join lock the user's row, before the family's. So two last adults leaving at once end with exactly one family deletion, a write that lost its right before it ran is a 404, and a cascade never meets another transaction's row locks (among requests on this release; see the deploy note above).
- The rule is enforced in tests: with a test-only trigger (`src/db/test-family-lock.ts`) the database rejects a family write made without the right lock. `src/family/lock.test.ts` runs every writer under it and pins which modules may write family rows. On a real server, `src/family/interleavings.postgres.test.ts` pauses every membership change against every write at every query, in both orders; `leave.postgres.test.ts` pins the named races; and `stress.postgres.test.ts` runs random concurrent operations on one family, then deletes it under load, checking for deadlocks, errors and broken invariants.

### Account

`/account`, from the header (the Account tab on a phone, your bundle in the brand bar on desktop): your Google email, sign out (Auth.js `signOut`, which deletes the database session), and your family's name with your display name in it. `src/account/actions.ts` renames only the session's own member row: the form's `memberId` must be that row, so another member's id, or a form left open while another account signed in, is a 404 and changes nothing. Names follow the same 1–80 trimmed-character rule as every member name.

### My list (wishes)

`src/items/`: `input.ts` holds `itemInput`, the one zod schema for a wish, used by both the editor form (`src/app/my-list/ItemForm.tsx`, for instant inline errors) and the server actions (`actions.ts`, the check that counts). Links must be http(s) and are stored normalized (a bare `rei.com/x` gets `https://`); prices are typed in dollars and stored as integer `priceCents`, parsed without floating point.

- Every mutation takes the actor from the session (`editor.ts`), loads the target list from the database (the item's own list, or the actor's for an add) and asks `canEditList` (`can-edit-list.ts`). Anything else is a 404. A client-sent item id only names the target. The write itself runs in `withEditableList`, one transaction that holds the family row (an ordinary write) and asks `canEditList` again before writing, so a leave or removal that commits first turns the write into a 404 (#50).
- `canEditList` allows the list's owner, or the adult who manages the kid that owns it (a `kid_managers` row in the same family). It is the one check for every list mutation.
- `/my-list` reads its wishes through `getListView` (as the list's owner), so it gets the owner's claim-free view (see Claims below). The kid editor reads only wishes.

### Bulk import and sharing (#59)

`src/drafts/`: pasted text goes through `extractLinks` (`src/links/extract.ts`: http(s) links, deduplicated, at most 25). `queueImport` stores them as `wish_drafts` rows on the target list, in one transaction under the family lock that also locks the list row (at most 50 drafts), skips links the list already has, and reserves the whole batch against the import rate limit (`reserveImport`, `link_import_counters`: 100 links an hour per user, all or nothing; single-link autofill keeps its own 30 per 10 minutes). The import screen then asks `lookUpDrafts` for three at a time; each call takes waiting drafts in one `UPDATE ... RETURNING`, so a link is fetched at most once, through the same `previewUrl` (SSRF-guarded fetcher and parser) as autofill. Each draft is reviewed in the single-wish editor and approved (`approveDraft`: `itemInput`, then delete the draft and add the wish in one transaction) or discarded. Drafts are never read outside the import screen. Every draft write runs through `withDraftWrite`, which is `withEditableList` (the same family lock and `canEditList` recheck as a wish add) plus the list row lock; a lookup is two such short transactions with the page fetches between them, holding nothing. So a kid's manager imports onto the kid's list and anyone else gets a 404.

`/add?url=` (and `?text=`, for Android apps that share text) opens My list with the new-wish sheet on that link; the browser looks it up after render through the rate-limited `previewLink`. `src/app/manifest.ts` declares the Android share target; `/help/share` has the iPhone Shortcut steps, with this site's origin filled in.

### Kids

`src/kids/`: kids don't sign in. A kid is a `members` row of kind `kid` with no `userId`, one `kid_managers` link to the adult who added them, and their own list, created in one transaction (`store.ts` `addKid`). M1 has one manager per kid; co-managers and handing a kid to another adult are on the Later list (#15).

- `/kids` ("Kids I manage") adds, renames and removes kids. "Edit {kid}'s list" opens `/members/[memberId]/edit`, which is the My list editor on the kid's list; adds there name the kid (`kidId`) and `canEditList` decides.
- Every kids action takes the adult from the session, parses its fields with zod (`input.ts`) and only matches a kid that adult manages, in their family; anything else (an adult, someone else's kid, another family) is a 404 and changes nothing.
- Removing a kid is one `DELETE` of the kid's `members` row, after a confirm. Foreign-key cascades delete their list, its items, any claims on those items and the manager link inside that statement, so it all goes or none of it does. It can't be undone.

### Claims

`src/claims/`: "I'll get this". Everyone in a family sees who is getting each wish, except the wish's owner: no family wishlist page sends the owner anything about claims on their wishes, not in the HTML, the RSC payload or an action response. Claim actions return outcomes such as `already_claimed` to the person acting, and the test-only `/test/my-claims` page (dev test mode only, unavailable in production) shows the signed-in claimer their own claim ids. Every claim action after the claim itself (bought, open or close to chip-in, chip in, leave, unclaim) names the claim the page showed, by its id, which only members other than the wish's owner are sent. A claim that is gone or was replaced, one the caller no longer organizes (or, for a leave, is no longer in), and any claim action from someone no longer in the family answer 404, so a tab left open across an unclaim and a re-claim never changes the new claim.

- Every claim a family wishlist page renders comes through `getListView` (`src/lists/listView.ts`), which `/my-list` and `/members/[memberId]` use. It reads claims only through `claimsVisibleTo` (its one caller) and passes the list to `redactForViewer` (`src/claims/redaction.ts`), the one redaction step. The kid editor reads wishes through `itemsOnList`, which selects no claim fields; its viewer is the kid's manager, who may see those claims anyway. The owner gets an `OwnerListView`, whose type has no claim field and whose items carry no claim key at all; anyone else gets a `ViewerListView` with `claim: { byMe, claimerName } | null` per wish. A kid never signs in, so the adults who manage a kid see claims on the kid's list like everyone else.
- `claimItem` / `unclaimItem` (`actions.ts`, rules in `store.ts`) take the actor from the session. You can't claim your own wish; a manager may claim their kid's (parents buy for their kids); only the claimer can unclaim. Results are `{ ok: true }` or `{ ok: false, reason }` and never name a claimer; an owner always gets `own_item` for their own wish, whether or not it is claimed.
- The `claims_item_unique` constraint decides races: the insert does nothing on conflict, so of any number of concurrent claims exactly one lands and the rest get `already_claimed` (`src/claims/claims.postgres.test.ts` runs it on a real server).
- No list read is cached (`"use cache"`): list pages read the session, so they render per request inside Suspense and only the claim-free shell is prerendered. `e2e/claim-redaction.spec.ts` records every HTML, RSC and action response the owner receives and checks none carries the claim.

### Design system

"Their Cloth": [DESIGN.md](DESIGN.md) is the source of truth, `mockups/under-wraps-r2/` the approved mockups. Tokens (light and dark) live in `src/ui/theme.css`, the shell (cloth header band, brand bar, snow sheet, phone tab bar) in `src/ui/shell/` and `src/ui/shell.css`, and the cloth system in `src/ui/cloth/`: nine dyes, seven tonal patterns, and each person's cloth derived from their member id (`clothFor`), so it needs no database column and is the same for every viewer. Tailwind's default palette, radii and shadows are cleared, so only the tokens exist. Run `pnpm dev` and open `/dev/ui` for a gallery of every primitive, dye and state, and `/dev/ui/list` for a member list built from the same fake data. The winter layer (snow, the pine sprig, the days-to-Christmas line) is one switch, `WINTER` in `src/ui/winter/winter.ts`; add `?season=off` to a `/dev` page to see it off. The `/dev` pages 404 in production builds unless `GIFT_DEV_UI=1` is set at build time (the e2e suite sets it).
