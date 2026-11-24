# gift-app

Gift-giving app for large families: shared wishlists, hidden claims, no duplicate gifts.

## Development

Requires Node 22 (22.13+) and pnpm (version pinned in `package.json` `packageManager`). Only the Node 22 line is supported (`engines.node` is `^22.13.0`; CI runs it via `.nvmrc`), and `engineStrict` makes `pnpm install` fail on any other version.

```sh
pnpm install
pnpm dev            # http://localhost:3000
```

| Command             | What it does                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`         | ESLint (next/core-web-vitals + typescript)                                                                                                                                 |
| `pnpm format:check` | Prettier check (`pnpm format` to fix)                                                                                                                                      |
| `pnpm typecheck`    | `next typegen && tsc --noEmit`                                                                                                                                             |
| `pnpm test`         | Vitest unit tests (`src/**/*.test.ts(x)`)                                                                                                                                  |
| `pnpm test:e2e`     | Playwright (Chromium, `phone` 390×844 + `laptop` 1440×900) runs `next build`, starts a fresh `next start` on port 3100 (`E2E_PORT`), then tests it; `pnpm e2e` is an alias |
| `pnpm check`        | lint + format check + typecheck + unit tests                                                                                                                               |

First e2e run needs a browser: `pnpm exec playwright install chromium`.

E2E never reuses a running server by default: if something already listens on the e2e port, Playwright errors instead of testing stale code (free the port or set `E2E_PORT`). To deliberately reuse a server you started yourself, set `E2E_REUSE_SERVER=1`; you are then responsible for it serving the current build.

The app name is a placeholder that lives only in `src/config/app.ts` (`APP_NAME`). Copy `.env.example` to `.env.local` for local secrets.

## Design system

Tokens live in `src/ui/theme.css` (from design brief #1); components in `src/ui/`. Tailwind's default palette, radii and shadows are cleared, so only the tokens exist. Run `pnpm dev` and open `/dev/ui` for a gallery of every component and state, and `/dev/ui/list` for a member list built from the same fake data. Add `?season=off` to turn the Christmas layer off. The `/dev` pages 404 in production builds unless `GIFT_DEV_UI=1` is set at build time (the e2e suite sets it).
