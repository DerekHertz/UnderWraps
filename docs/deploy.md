# Deploy to Vercel and Neon

This checklist takes the app from the GitHub repo to a live production URL. You create the accounts and enter every secret yourself. Nothing in this repo holds a secret value.

`<domain>` is the production domain Vercel assigns on the first deploy (step 6), usually `<project>.vercel.app` for the project name you pick in step 4 (Vercel adds a suffix when the name is taken). This repo's own deploy is the Vercel project `underwraps` at `underwraps-family.vercel.app`. Google sign-in works only on a domain registered with Google, so you register it in step 7, once Vercel has shown you the real one.

## 1. Create the Neon database

1. At [console.neon.tech](https://console.neon.tech), create a project in **US East (N. Virginia)**, `us-east-1`, the region closest to Vercel's default.
2. On the project dashboard, click **Connect**.
3. With **Connection pooling** on, copy the connection string. Its host contains `-pooler`: this is the **pooled URL**.
4. With **Connection pooling** off, copy it again. Its host has no `-pooler`: this is the **direct URL**.

Keep both strings private until step 5. Never paste them into chat, an issue or a commit.

The app reads the pooled URL (`DATABASE_URL`) through node-postgres; the pooler keeps many function instances from exhausting Postgres. Keep Vercel's **Fluid compute** on (the default): `attachDatabasePool` relies on it to close idle connections before an instance suspends. Migrations use the direct URL (`DATABASE_URL_UNPOOLED`), as Neon recommends for schema changes.

## 2. Create the Google OAuth client

1. At [console.cloud.google.com](https://console.cloud.google.com), create a project, for example `under-wraps`.
2. Open **Google Auth Platform** (older consoles: **APIs & Services > OAuth consent screen**).
3. Under **Branding**, set the app name (**Under Wraps**) and your support email.
4. Under **Audience**, choose **External** and click **Publish app**, so any family member's Google account can sign in. The app asks only for name, email and profile photo, so Google requires no review.
5. Under **Clients**, click **Create client** and choose **Web application**. Leave the origins and redirect URIs empty; step 7 adds them.
6. Click **Create**. Copy the **Client ID** and **Client secret**.

## 3. Generate `AUTH_SECRET`

On a laptop with Node installed:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Copy the 44-character output. Don't use `npx auth secret`: the npm `auth` package is now Better Auth's CLI, not Auth.js's.

## 4. Import the repo into Vercel

1. At [vercel.com](https://vercel.com), sign in with GitHub and click **Add New > Project**.
2. Import `DerekHertz/UnderWraps` (or your fork).
3. Set **Project Name** to your `<project>` name. Leave **Framework Preset** as **Next.js** and **Root Directory** as `./`.
4. Leave **Build Command** alone: `vercel.json` sets it to `node scripts/vercel-build.mjs`.
5. Open **Environment Variables** and add the variables from step 5 before you click **Deploy**.

## 5. Set the environment variables

Add each variable on the import screen, or later under **Settings > Environment Variables**.

<!-- rule: preview-database = production-url-never -->

**Preview deployments must never receive the production `DATABASE_URL`** (or `DATABASE_URL_UNPOOLED`). Every variable except `ENABLE_EXPERIMENTAL_COREPACK` is scoped to **Production** only: clear the **Preview** and **Development** boxes. A preview build then has no database URL, so it can never read, write or migrate the production database. The build does not check this for you; the scoping is the guard.

| Name                           | Value                           | Environments |
| ------------------------------ | ------------------------------- | ------------ |
| `DATABASE_URL`                 | Neon pooled URL (step 1.3)      | Production   |
| `DATABASE_URL_UNPOOLED`        | Neon direct URL (step 1.4)      | Production   |
| `AUTH_SECRET`                  | Output of step 3                | Production   |
| `AUTH_GOOGLE_ID`               | Google Client ID (step 2.6)     | Production   |
| `AUTH_GOOGLE_SECRET`           | Google Client secret (step 2.6) | Production   |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`                             | All          |

`ENABLE_EXPERIMENTAL_COREPACK=1` makes Vercel install with the pnpm version pinned in `package.json`. Optionally, change `sslmode=require` to `sslmode=verify-full` in both URLs: node-postgres already verifies the certificate for `require` but warns that its meaning will change.

Never set these on Vercel:

- `AUTH_TEST_MODE`: it turns on the test-only sign-in. A production build fails if it is set.
- `GIFT_DEV_UI`: it builds the `/dev` design gallery into the app. A production build fails if it is set.
- `AUTH_URL` and `AUTH_TRUST_HOST`: Auth.js reads the host from the request on Vercel, and an `AUTH_URL` would break sign-in on a second domain.

If a required variable is missing or malformed, the build stops with `Invalid environment. Fix these and redeploy`, naming each variable but never its value, and the last good deployment stays live. The check is `src/env.ts`, run from `next.config.ts`.

## 6. Deploy

1. Confirm that **Automatically expose System Environment Variables** is checked (Vercel also calls it **Enable access to System Environment Variables**; it is on for new projects). The build reads `VERCEL_ENV` from it and fails with `VERCEL_ENV must be one of production, preview, development` without it.
2. Click **Deploy**. A production build log ends with `Applying migrations (VERCEL_ENV=production)` and the drizzle-kit output; the first deploy creates every table.
3. Open **Settings > Domains** and write down the production domain. This is `<domain>`. Google sign-in fails until step 7.

How migrations run:

- Every production deploy runs `next build`, then applies the pending migrations in `drizzle/` over `DATABASE_URL_UNPOOLED`, all in one transaction: if one fails, none apply, the build fails and the previous deployment keeps serving.

<!-- rule: preview-migrations = never -->

- Preview deploys never migrate: `scripts/vercel-build.mjs` checks `VERCEL_ENV` before it reads any URL. A build with no `VERCEL_ENV` fails instead.

<!-- rule: migrations-backward-compatible = required -->

- **Migrations are expand/contract.** A migration lands before the new code goes live, so the previous release runs briefly against the new schema. Add columns and tables first; drop or rename them only in a later release, after no deployed code reads them.
- `pnpm check:migrations` (CI's **Migration guard**) fails a PR that edits migration history or adds a migration with any statement outside its allowlist of known-safe expand steps (new tables, types, schemas, non-unique indexes on plain columns, `ADD VALUE`, nullable columns or columns with a constant default, `DROP NOT NULL`, constraints on new tables, a `UNIQUE` that includes a new nullable column, foreign keys only from a new table and only `ON DELETE CASCADE`, backfills of a new column from a constant or the same row, `COMMENT ON`; the full list is in `scripts/check-migrations-lib.mjs`). On an existing table it rejects `SET DEFAULT`, `DROP CONSTRAINT`, expression and partial indexes, `INCLUDE`, `GENERATED` expressions and serial or identity columns; a cast in a default or backfill may name only a built-in scalar type or `member_kind`. A contract step passes only with a `-- contract: <reason>` comment line, which the check prints for review.

## 7. Register the domain with Google

1. In **Google Auth Platform > Clients**, open the client from step 2.
2. Under **Authorized JavaScript origins**, add `https://<domain>`.
3. Under **Authorized redirect URIs**, add `https://<domain>/api/auth/callback/google`, and optionally `http://localhost:3000/api/auth/callback/google` for local Google sign-in with `pnpm dev`.
4. Click **Save**. A change can take from 5 minutes to a few hours to apply.

Preview deployments get a new URL on every push, so they are not registered: Google sign-in works only on `<domain>`.

## 8. Check the live site

1. From a clone of the repo, run `pnpm smoke:prod https://<domain>`. Every line must say `PASS`. It sends only GET requests and checks that `/sign-in` and `/api/auth/providers` offer Google only (no test sign-in), that `/dev/ui` and a `/dev/img/` gallery photo answer 404, and that `/test/seed-list` signed out is a 404 or a redirect to this site's `/sign-in`. It also checks that `/api/health` answers 200 with `db: "up"` and `schema: "match"` (the database's newest migration is this build's); for a deployment URL behind Vercel Authentication, set `VERCEL_AUTOMATION_BYPASS_SECRET` in the environment and it is sent as a header, never printed.
2. On a phone, open `https://<domain>`, sign in with Google, and create a family or join one with an invite link.
3. On a laptop, open `https://<domain>` and sign in with Google.

## Backfill link details (one time)

<!-- rule: production-secrets = agents-never -->

`pnpm backfill:previews` fills what is empty on wishes saved with a link before autofill could read their page: the price, the picture, and the name only when it is just the link itself. It uses the wish editor's lookup with the same safety checks, one page at a time, 1.5 seconds apart, at most 25 lookups per shop per run. When it stops at that limit, the report ends with `Not finished` and the command to continue (`--from <position>`). Without `--apply` it is a dry run that writes nothing. It never migrates; it stops if the database isn't at this checkout's latest migration. If someone edits a wish during a lookup, their edit wins. Run it yourself from a clone on your laptop; agents never handle production credentials.

1. In the clone, run `pnpm install`. Install the Vercel CLI and sign in; the repo doesn't ship it:

   ```sh
   npm i -g vercel
   vercel login
   ```

2. Link the clone to the production project. A fresh clone has no `.vercel/project.json`, so `vercel env pull` has nothing to pull from until you do:

   ```sh
   vercel link --project underwraps
   ```

   Pick the team that owns `underwraps` when asked (for your own copy, your `<project>` from step 4). It writes `.vercel/`, which is gitignored.

3. Pull the production environment into `.env.production.local`, the file `--production` reads. Git ignores it by default (`.env.*`), but it holds production secrets, so never force-add it:

   ```sh
   vercel env pull .env.production.local --environment=production
   ```

   If `DATABASE_URL` comes back empty (Vercel doesn't hand out Sensitive values), set it to the Neon pooled URL yourself.

4. Dry run:

   ```sh
   pnpm backfill:previews --production
   ```

   With `--production` the database comes only from `DATABASE_URL` in `.env.production.local`, written out in full (user, host, database; a `$` in the password as `%24`). It refuses to run, before connecting, if your shell exports a different `DATABASE_URL` or any `PG…` variable (`PGHOST`, `PGDATABASE`, `PGSERVICE` and the rest); unset them. Once connected it prints `Connected: database "…" as role "…", schema public, Neon branch "br-…" (fingerprint …)`: the server's own answer, and a short hash of the cluster identity, database, role, schema, wishes table and Neon project and branch. **Write down the database, role, branch and fingerprint, and check the branch is production's as the Neon console names it**; a Neon branch (a preview's, say) copies everything else from its parent.

5. Review the report: the counts and shop hosts should look right. Nothing has been written.

6. Apply:

   ```sh
   pnpm backfill:previews --production --apply
   ```

   **Check the `Connected:` line before the run gets far. If the database, role, branch or fingerprint differs from the dry run you reviewed, press Ctrl+C and stop:** you are writing to a different database, or as a different role, than the one you reviewed. Find out why before running again. (The fingerprint also changes if the role gains or loses permission to read `pg_control_system()`; if nobody touched the database, ask whether anyone changed that role's privileges.) Each wish is written in its own transaction under its family's lock, so the app stays live.

7. If the report ends with `Not finished`, run the command it prints (dry run first if you want), until it doesn't.
8. Delete `.env.production.local`. The script only reads it; nothing else needs it afterward.

Without `--production`, the script uses the same environment as `pnpm dev` (`.env.local`, or the local PGlite in `./.pglite`). It refuses to run under `CI`, `NODE_ENV=test` or `TEST_POSTGRES_URL`.

## Family cap and waitlist

The app lets people start families while fewer than 35 exist (`FAMILY_CAP` in `src/family/cap.ts`; every row in `families` counts). Approvals (below) are let in whatever the count, so they can take the total above 35. Once 35 or more exist, someone who tries to start a family is put on the waitlist and sees "You're on the waitlist" on the home page instead of the Create family form. Joining a family by invite link is never capped. No environment variable or request changes the cap in a production build.

<!-- rule: production-secrets = agents-never -->

`pnpm waitlist` lists the waitlist or lets one person in. It picks and checks the database exactly as `pnpm backfill:previews` does (steps 1 to 3 and the `Connected:` line above), so set it up the same way. Run it yourself; agents never handle production credentials.

1. List first:

   ```sh
   pnpm waitlist --production --list
   ```

   Read the `Connected:` line: **write down the database, role, Neon branch and fingerprint, and check the branch is production's as the Neon console names it.** Then read the list: the family count and each entry, oldest first, with whether it is approved.

2. Approve one person by the email in the list, passing the fingerprint from the list's `Connected:` line:

   ```sh
   pnpm waitlist --production --approve <email> --fingerprint <fingerprint>
   ```

   It refuses, with nothing written, unless `--fingerprint` is given and equals the fingerprint of the database it connected to: if it says so, run `--list` again and find out why the database differs before approving. **Also check its `Connected:` line shows the same database, role and branch as the list you read. If anything differs, stop:** you are writing to a different database than the one you listed.

`--approve` lets the waitlisted person with that email (ignoring case) start one family whatever the count; it changes nothing for anyone who isn't on the waitlist. They see the form the next time they open the app. Their entry is removed when they start a family or join one by invite, so an approval is used once. It is also removed when they leave a family, are removed from one or delete theirs, in case a release from before the cap let them in and left it behind. Someone who asks again after that is admitted while fewer than 35 families exist, and put back on the waitlist only while the cap is still full. An entry listed as in a family was left by a release from before the cap. Without `--production` it uses your local database only, and needs no `--fingerprint` (one given is still checked): it refuses a `DATABASE_URL` whose host isn't `localhost`, `127.0.0.1` or `::1`. It also refuses to run under `CI`, `NODE_ENV=test` or `TEST_POSTGRES_URL`.

The cap is enforced by the release that serves the request. After an **Instant Rollback** to a release from before the cap, family creation is not capped until the next forward deploy; the same is true for creates the old release handles while a deploy overlaps it.

<!-- rule: rollback-ready = required -->

## Roll back

- **Bad code.** In Vercel **Deployments**, choose the last good production deployment and click **Instant Rollback**.
- **Bad migration.** A rollback does not undo a migration. Fix forward with a new migration. If data is damaged, use Neon's restore (**Branches > Restore**) to a time before the deploy; it drops every write made after that time.
- **Leaked secret.** Create a new value (Google client secret, `AUTH_SECRET`, or a Neon role password), update it in Vercel, and redeploy.
