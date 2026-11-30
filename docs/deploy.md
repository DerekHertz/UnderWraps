# Deploy to Vercel and Neon

This checklist takes the app from the GitHub repo to a live production URL. You create the accounts and enter every secret yourself. Nothing in this repo holds a secret value.

You can do most steps on a phone. Step 3 needs a laptop with Node installed.

`<domain>` in these steps is the production domain Vercel assigns on the first deploy (step 6). It is usually `<project>.vercel.app`, where `<project>` is the project name you pick in step 4, but Vercel adds a suffix when that name is taken. Google sign-in only works on a domain registered with Google, so you register it in step 7, after Vercel shows you the real one.

## 1. Create the Neon database

1. Sign in at [console.neon.tech](https://console.neon.tech) and create a project. Pick the region closest to Vercel's default, **US East (N. Virginia)**, `us-east-1`.
2. On the project dashboard, click **Connect**.
3. Turn **Connection pooling** on. Copy the connection string. Its host contains `-pooler`. This is the **pooled URL**.
4. Turn **Connection pooling** off. Copy the connection string again. Its host has no `-pooler`. This is the **direct URL**.

Keep both strings somewhere private until step 5. Don't paste them into chat, an issue, or a commit.

Why two URLs:

- The app uses the pooled URL (`DATABASE_URL`) through node-postgres. Each Vercel function instance keeps a small pool of connections, and the pooler keeps many instances from exhausting Postgres. Keep Vercel's **Fluid compute** on (the default for new projects): `attachDatabasePool` relies on it to close idle connections before an instance suspends.
- Migrations use the direct URL (`DATABASE_URL_UNPOOLED`). Neon recommends a direct connection for schema changes.

## 2. Create the Google OAuth client

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project, for example `under-wraps`.
2. Open **Google Auth Platform**. Older consoles call it **APIs & Services > OAuth consent screen**.
3. Under **Branding**, set the app name (**Under Wraps**) and your support email.
4. Under **Audience**, choose **External**. Click **Publish app** so that any family member's Google account can sign in. The app asks only for name, email, and profile photo, so Google does not require a review.
5. Under **Clients**, click **Create client**. Choose **Web application**.
6. Leave **Authorized JavaScript origins** and **Authorized redirect URIs** empty for now. You add the production domain in step 7, once Vercel has assigned it. The deploy needs this client's ID and secret, so the client comes first.
7. Click **Create**. Copy the **Client ID** and the **Client secret**.

## 3. Generate `AUTH_SECRET`

On your laptop, run:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Copy the output. It is 44 characters long.

Don't use `npx auth secret`. The `auth` package on npm is now Better Auth's command-line tool, not Auth.js's.

## 4. Import the repo into Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub. Click **Add New > Project**.
2. Import `DerekHertz/gift-app`. Allow Vercel's GitHub app to read the repo if it asks.
3. Set **Project Name** to your `<project>` name.
4. Leave **Framework Preset** as **Next.js** and **Root Directory** as `./`.
5. Leave **Build Command** alone. `vercel.json` sets it to `node scripts/vercel-build.mjs`.
6. Open **Environment Variables** and add the variables from step 5 before you click **Deploy**.

## 5. Set the environment variables

Add each variable on the import screen, or later under **Settings > Environment Variables**.

Set every variable except `ENABLE_EXPERIMENTAL_COREPACK` for **Production** only. Clear the **Preview** and **Development** boxes. A preview deployment then has no database URL, so it can never read or migrate the production database.

| Name                           | Value                           | Environments |
| ------------------------------ | ------------------------------- | ------------ |
| `DATABASE_URL`                 | Neon pooled URL (step 1.3)      | Production   |
| `DATABASE_URL_UNPOOLED`        | Neon direct URL (step 1.4)      | Production   |
| `AUTH_SECRET`                  | Output of step 3                | Production   |
| `AUTH_GOOGLE_ID`               | Google Client ID (step 2.7)     | Production   |
| `AUTH_GOOGLE_SECRET`           | Google Client secret (step 2.7) | Production   |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`                             | All          |

`ENABLE_EXPERIMENTAL_COREPACK=1` makes Vercel install with the pnpm version pinned in `package.json` (`packageManager`).

Optional: in both database URLs, replace `sslmode=require` with `sslmode=verify-full`. node-postgres already verifies the certificate and hostname for `require`, but it logs a warning that the meaning will change. `verify-full` silences the warning and keeps both checks.

Never set these on Vercel:

- `AUTH_TEST_MODE`. It turns on the test-only sign-in. The build fails if it is set.
- `GIFT_DEV_UI`. It builds the `/dev` design gallery into the app. A production build fails if it is set.
- `AUTH_URL` and `AUTH_TRUST_HOST`. Auth.js reads the host from the request when Vercel's `VERCEL` variable is set, so neither is needed. An `AUTH_URL` would also break sign-in on any second domain.

If a required variable is missing or malformed, the build stops with a message like this, and the last good deployment stays live:

```
Invalid environment. Fix these and redeploy (see docs/deploy.md):
- AUTH_GOOGLE_ID is required in production (VERCEL_ENV=production)
```

The message names the variable, never its value. The check is `src/env.ts`, run from `next.config.ts`.

## 6. Deploy

1. Before you click **Deploy**, check the system variables setting. On the import screen, or later under **Settings > Environment Variables**, confirm that **Automatically expose System Environment Variables** is checked. Vercel also calls it **Enable access to System Environment Variables**. It is on for new projects. The build reads `VERCEL_ENV` from it.
2. Click **Deploy**.
3. Watch the build log. On a production deploy it ends with `Applying migrations (VERCEL_ENV=production)` and the drizzle-kit migrate output. The first deploy creates every table. If the first build fails with `VERCEL_ENV must be one of production, preview, development`, system environment variables are not exposed: enable **Automatically expose System Environment Variables** (Vercel also calls it **Enable access to System Environment Variables**) and redeploy.
4. When the build finishes, open **Settings > Domains**. Confirm that the production domain is the one Vercel assigned, and write it down. This is `<domain>` from here on. Sign-in with Google fails until step 7.

How migrations run:

- Every production deploy runs `next build`, then applies pending migrations in `drizzle/` to `DATABASE_URL_UNPOOLED`.
- Preview deploys skip migrations. `scripts/vercel-build.mjs` checks `VERCEL_ENV` before it reads any URL, and previews have no URL anyway. A build with no `VERCEL_ENV` fails instead of skipping.
- All pending migrations apply in one transaction. If one fails, none apply, the build fails, and the previous deployment keeps serving.
- A migration lands before the new code goes live, so the old code runs briefly against the new schema. Write migrations that the previous release can still run against: add columns and tables first, and drop them in a later release.

## 7. Register the domain with Google

1. Back in [console.cloud.google.com](https://console.cloud.google.com), open **Google Auth Platform > Clients** and open the client from step 2.
2. Under **Authorized JavaScript origins**, add `https://<domain>`.
3. Under **Authorized redirect URIs**, add exactly:
   - `https://<domain>/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google` (optional, for local sign-in with `pnpm dev`)
4. Click **Save**. Google says a change can take from 5 minutes to a few hours to apply.

Preview deployments get a different URL for every push, so they are not added here. Google sign-in works only on `<domain>`.

## 8. Check the live site

Use the same `https://<domain>` for every check.

1. On your laptop, from a clone of the repo, run:

   ```sh
   pnpm smoke:prod https://<domain>
   ```

   Every line must say `PASS`. It sends only GET requests. The checks:
   - `/sign-in` answers 200 with Google sign-in and no test form.
   - `/api/auth/providers` lists Google only. This and the check above prove the test-only sign-in is off.
   - `/dev/ui` answers 404.
   - `/dev/img/dutch-oven.jpg`, a gallery photo that exists, answers 404. Its handler checks the gallery's gate on its own.
   - `/test/seed-list` answers 404 or redirects to this site's own `/sign-in`. This proves only that a signed-out visitor never sees the seed form, not that the route is gone.

2. On your phone, open `https://<domain>`. Sign in with Google. Create the family, or join it with an invite link.
3. On your laptop, open `https://<domain>` and sign in with Google.
4. Take screenshots of the signed-in app at phone width (390 px) and laptop width (1440 px). Post them on issue #12 with the live URL and the smoke output.

## Backfill link details (one time)

Some wishes were saved with a link before autofill could read their page, so their price or picture is missing. `pnpm backfill:previews` looks up each wish that has a link and fills only what's empty:

- the price, when there is none;
- the picture, when there is none;
- the name, only when it is just the link itself. A name someone typed is never changed.

It uses the same lookup as the wish editor, with the same safety checks and time limits. It looks up one page at a time, waits 1.5 seconds between lookups, and looks up at most 25 wishes per shop in a run. Wishes are handled in the order they were saved. When the next wish is on a shop that has already had its 25 lookups, the run stops there: nothing from that wish on is looked up, for any shop. The report then ends with the command to continue: the same command with `--from <position>` added, which starts the next run at that wish. Everything before it was handled, so no page is ever looked up twice. Running it again without `--from` starts from the top and stops at the same place.

It is a dry run unless you add `--apply`. A dry run writes nothing at all. The script opens the database as it is and never migrates it; if the database isn't at this checkout's latest migration, it stops before reading any wishes and says which migration it found. The report lists each wish by id with the shop's host name and the fields it would set. It never prints a full link, a wish name, a connection string, or a file path. Running `--apply` twice is safe: the second run finds nothing left to fill.

If someone edits a wish while the script is looking it up, their edit wins: a wish whose link changed is skipped, and a field is filled only if it still holds what the script saw before the lookup. A price someone cleared stays cleared.

Run it yourself from a clone of the repo on your laptop. Agents never handle production credentials.

1. Pull the production environment into a file that stays on your laptop. Every `.env.*` file is gitignored.

   ```sh
   vercel env pull .env.production.local --environment=production
   ```

   If `DATABASE_URL` comes back empty (Vercel doesn't hand out Sensitive values), open `.env.production.local` and set `DATABASE_URL` to the Neon pooled URL (step 1.3) yourself.

2. Run the dry run and read the report. With `--production` the database comes only from `DATABASE_URL` in `.env.production.local`, and it has to name the user and the database in full. The script refuses to run, before it connects, if:

   - the file has no `DATABASE_URL`, or your shell exports a different one (unset it with `unset DATABASE_URL`, or `Remove-Item Env:DATABASE_URL` in PowerShell);
   - the URL isn't a well-formed `postgres://` or `postgresql://` URL with a user name, a host and a database name, for example a bad port, a missing `neondb_owner@` or a missing `/neondb`. The only query parameters it accepts are `sslmode` and `channel_binding`, as in Neon's URL;
   - the value contains `$`. Next would expand `$NAME` from other variables and the script won't, so write the URL out in full. Write a `$` in the password as `%24`;
   - any `PG…` variable (`PGHOST`, `PGDATABASE`, `PGPORT`, `PGUSER`, `PGSERVICE`, `PGOPTIONS` and the rest) is set in your shell or an environment file. Postgres clients read those to pick or change the database. Unset them.

   It then connects with the URL exactly as the app does, and asks the server what it reached. The first lines say which environment files it loaded, then `Connected: database "neondb" as role "neondb_owner", schema public, Neon branch "br-…" (fingerprint 1a2b3c4d5e)`, then the migration the database is at. The database, role and branch are the server's own answer, and the script always reads and writes the app's tables in the `public` schema, whatever the role's own search path says. The fingerprint is a short hash of the server's answer: the cluster's identity, the database, the role, the schema, the wishes table and, on Neon, the project and branch ids. A Neon branch (a Vercel preview's, say) copies everything else from its parent, so check that the branch is production's, as the Neon console names it. On Postgres outside Neon there's no `Neon branch` part. The fingerprint holds no password and nothing else secret. Write down the database, the role, the branch and the fingerprint.

   The cluster's identity is its system identifier when the role may read `pg_control_system()`, and otherwise the server's address and port. So if that permission changes between two runs (a grant or a revoke), the fingerprint changes too, though the database, role, branch and table are the same. Runs with the same permission print the same fingerprint. If a fingerprint changes and nobody touched the database, ask whether anyone changed that role's privileges before you go on.

   ```sh
   pnpm backfill:previews --production
   ```

3. Review it. Check that the counts look right and that the hosts are shops you expect. Nothing has been written yet.

4. Apply it. Each wish is written in its own transaction under its family's lock, so the app can stay live while it runs. Before it gets far, check that the `Connected:` line shows the same database, role, branch and fingerprint as the dry run. If any of them differs, you are writing to a different database, or as a different role, from the one you reviewed: press Ctrl+C and find out why.

   ```sh
   pnpm backfill:previews --production --apply
   ```

5. If the report ends with `Not finished`, run the command it gives (for example `pnpm backfill:previews --production --apply --from 1234`), once as a dry run without `--apply` first if you want to review it. Repeat until the report doesn't end with `Not finished`.

6. Delete `.env.production.local` when you're done.

Without `--production`, the script uses the same environment as `pnpm dev`: `.env.local`, or the local PGlite database in `./.pglite` (`Database: local PGlite`, with a fingerprint of its folder). A Postgres `DATABASE_URL` there follows the same rules as above. It won't create a PGlite database that isn't there. It refuses to run at all under `CI`, `NODE_ENV=test` or `TEST_POSTGRES_URL`, so a test or CI job never opens an app database.

## Roll back

- **Bad code.** In Vercel, open **Deployments**, choose the last good production deployment, and click **Instant Rollback**. The site switches in seconds.
- **Bad migration.** A rollback does not undo a migration. Fix forward with a new migration in a pull request. If data is damaged, use Neon's restore (**Branches > Restore**) to go back to a time before the deploy. A restore drops every write made after that time.
- **Leaked secret.** Create a new value (a new Google client secret, a new `AUTH_SECRET`, or a new Neon password under **Roles**), update it in Vercel, and redeploy.
