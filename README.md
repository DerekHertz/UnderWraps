# gift-app

Gift-giving app for large families: shared wishlists, hidden claims, no duplicate gifts.

## Development

Requires Node 22+ and pnpm (version pinned in `package.json` `packageManager`).

```sh
pnpm install
pnpm dev            # http://localhost:3000
```

| Command             | What it does                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`         | ESLint (next/core-web-vitals + typescript)                                                                            |
| `pnpm format:check` | Prettier check (`pnpm format` to fix)                                                                                 |
| `pnpm typecheck`    | `next typegen && tsc --noEmit`                                                                                        |
| `pnpm test`         | Vitest unit tests (`src/**/*.test.ts(x)`)                                                                             |
| `pnpm test:e2e`     | Playwright (Chromium, `phone` 390×844 + `laptop` 1440×900) against `next build && next start`; `pnpm e2e` is an alias |
| `pnpm check`        | lint + format check + typecheck + unit tests                                                                          |

First e2e run needs a browser: `pnpm exec playwright install chromium`.

The app name is a placeholder that lives only in `src/config/app.ts` (`APP_NAME`). Copy `.env.example` to `.env.local` for local secrets.
