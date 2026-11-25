# Deploy to Vercel and Neon

This checklist takes the app from the GitHub repo to a live production URL. You create the accounts and enter every secret yourself. Nothing in this repo holds a secret value.

You can do most steps on a phone. Step 3 needs a laptop with Node installed.

The production URL in these steps is `https://<project>.vercel.app`, where `<project>` is the Vercel project name you pick in step 4. Choose the name now, for example `hertzell-gifts`, and use it everywhere `<project>` appears.

## 1. Create the Neon database

1. Sign in at [console.neon.tech](https://console.neon.tech) and create a project. Pick the region closest to Vercel's default, **US East (N. Virginia)**, `us-east-1`.
2. On the project dashboard, click **Connect**.
3. Turn **Connection pooling** on. Copy the connection string. Its host contains `-pooler`. This is the **pooled URL**.
4. Turn **Connection pooling** off. Copy the connection string again. Its host has no `-pooler`. This is the **direct URL**.

Keep both strings somewhere private until step 5. Don't paste them into chat, an issue, or a commit.

Why two URLs:

- The app uses the pooled URL (`DATABASE_URL`). Each Vercel function opens its own connection, and the pooler keeps that from exhausting Postgres.
- Migrations use the direct URL (`DATABASE_URL_UNPOOLED`). Neon recommends a direct connection for schema changes.

## 2. Create the Google OAuth client

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project, for example `gift-app`.
2. Open **Google Auth Platform**. Older consoles call it **APIs & Services > OAuth consent screen**.
3. Under **Branding**, set the app name and your support email.
4. Under **Audience**, choose **External**. Click **Publish app** so that any family member's Google account can sign in. The app asks only for name, email, and profile photo, so Google does not require a review. If you leave it in **Testing**, add each family member's email under **Test users**.
5. Under **Clients**, click **Create client**. Choose **Web application**.
6. Under **Authorized JavaScript origins**, add `https://<project>.vercel.app`.
7. Under **Authorized redirect URIs**, add exactly:
   - `https://<project>.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google` (optional, for local sign-in with `pnpm dev`)
8. Click **Create**. Copy the **Client ID** and the **Client secret**.

Preview deployments get a different URL for every push, so they are not added here. Google sign-in works only on the production URL.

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
| `AUTH_GOOGLE_ID`               | Google Client ID (step 2.8)     | Production   |
| `AUTH_GOOGLE_SECRET`           | Google Client secret (step 2.8) | Production   |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`                             | All          |

`ENABLE_EXPERIMENTAL_COREPACK=1` makes Vercel install with the pnpm version pinned in `package.json` (`packageManager`).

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

1. Click **Deploy**.
2. Watch the build log. On a production deploy it ends with `Applying migrations (VERCEL_ENV=production)` and the drizzle-kit migrate output. The first deploy creates every table.
3. When the build finishes, open **Settings > Domains**. Confirm that the production domain is `<project>.vercel.app`. If Vercel added a suffix, put the real domain into the Google client (step 2.6 and 2.7).

How migrations run:

- Every production deploy runs `next build`, then applies pending migrations in `drizzle/` to `DATABASE_URL_UNPOOLED`.
- Preview deploys skip migrations. `scripts/vercel-build.mjs` checks `VERCEL_ENV` before it reads any URL, and previews have no URL anyway.
- All pending migrations apply in one transaction. If one fails, none apply, the build fails, and the previous deployment keeps serving.
- A migration lands before the new code goes live, so the old code runs briefly against the new schema. Write migrations that the previous release can still run against: add columns and tables first, and drop them in a later release.

## 7. Check the live site

1. On your laptop, from a clone of the repo, run:

   ```sh
   pnpm smoke:prod https://<project>.vercel.app
   ```

   Every line must say `PASS`. The script checks that `/sign-in` answers 200 with Google sign-in and no test form, that `/api/auth/providers` lists Google only, that `/dev/ui` answers 404, and that `/test/seed-list` is not served. It sends only GET requests.

2. On your phone, open `https://<project>.vercel.app`. Sign in with Google. Create the family, or join it with an invite link.
3. On your laptop, open the same URL and sign in with Google.
4. Take screenshots of the signed-in app at phone width (390 px) and laptop width (1440 px). Post them on issue #12 with the live URL and the smoke output.

## Roll back

- **Bad code.** In Vercel, open **Deployments**, choose the last good production deployment, and click **Instant Rollback**. The site switches in seconds.
- **Bad migration.** A rollback does not undo a migration. Fix forward with a new migration in a pull request. If data is damaged, use Neon's restore (**Branches > Restore**) to go back to a time before the deploy. A restore drops every write made after that time.
- **Leaked secret.** Create a new value (a new Google client secret, a new `AUTH_SECRET`, or a new Neon password under **Roles**), update it in Vercel, and redeploy.
