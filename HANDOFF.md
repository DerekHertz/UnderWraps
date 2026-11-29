# Under Wraps — Coordinator HANDOFF

Snapshot: Sunday, Nov 29, 2026 (America/Los_Angeles). Repo: **DerekHertz/UnderWraps**. It was renamed from gift-app, and GitHub redirects the old name. The local checkout is still `C:\Users\Derek\source\repos\gift-app`.

main HEAD: 3894628, the merge of #86.

- M2 is closed.
- M1's MVP shipped, but the milestone stays open: #12 waits on Derek's sign-in screenshots, and #1 is kept open for history.
- The brand milestone "Brand: Under Wraps" is complete except #87, a small focus-ring fix.
- M3 (family agent) is designed in #60 and waits on Derek's decisions.
- Branch protection on main is off.

**Live: https://underwraps-family.vercel.app.** Derek moved the domain on Nov 28; the old gift-app-tan.vercel.app redirects (307) to it. The Vercel project is named `underwraps` and the Neon project is `quiet-wave-51522143`.

**GitHub Actions minutes are out until Dec 2.** Until then a Codex full local run stands in for CI; see Merge policy. On Dec 2, re-run CI on main and confirm it passes with the trimmed workflow from #82.

## Goal

Ship a usable holiday gift-giving app for large families by the end of the week of Nov 23, 2026. Milestone M1: Usable MVP is due Nov 29, 2026. After M1, grow in small milestones toward a public demo and a resume-ready README.

Done means merged, deployed, and the README and demo updated.

## Stack

Next.js 16 App Router, TypeScript strict, Tailwind 4, pnpm, Node ^22.13.0 (.nvmrc / engineStrict). ESLint, Prettier, Vitest, Playwright (Chromium projects phone 390×844 and laptop 1440×900, production server on port 3100). Neon Postgres + Drizzle; PGlite in tests. `db:generate` / `db:migrate` run through `scripts/drizzle-kit.mjs`, which loads `.env*` with `@next/env` `loadEnvConfig` (same order as `next dev`) so `.env.local` wins; don't run bare drizzle-kit. Auth.js Google. Vercel.

Required CI checks (workflow CI, exact job names): Lint, Typecheck, Unit tests (postgres:17 service, `TEST_POSTGRES_URL`), E2E (Playwright, Chromium).

Advisory CI job, not required: `Verify (non-required)` runs `pnpm verify` and uploads `verification-artifacts` (#42). Since #82 it runs only on pushes to main.

Also since #82:

- Draft PRs skip CI until they're marked ready.
- Playwright browsers are cached.
- There are no path filters.

The E2E job took about 16–17 minutes against its 20-minute limit after #79. If it creeps up, the next step is sharding, which needs Derek's OK.

## Design

**"Their Cloth"**, approved by Derek on Nov 28, 2026. The full system is in DESIGN.md (source of truth) and PRODUCT.md.

- Fonts: Kaisei Opti for names and titles, Albert Sans for UI.
- Colors: snow ground, night ink, berry as the only accent, and nine dye cloths. Each person gets one cloth from `clothFor(memberId)`.
- Wishes are furoshiki bundles. Givers see the wrap state; owners always see the Open form.
- Opening a wish unties it into a bottom sheet on phones and a 460px panel on desktop.
- The phone tab bar shows below 900px, desktop nav links at 900px and up.
- The winter layer sits behind one switch.

Mockups are in `mockups/under-wraps-r2/`, and the single icon source is `src/brand/icon.svg` (`pnpm brand:icons`). Draft PR #69 (r1 directions without the furoshiki) stays unmerged as a parts bin. #1 is the original brief and stays open for history.

## Done so far

- #16 merged Nov 24, 10:07 AM PT. Scaffold, lint/format, Vitest, Playwright, CI. Closed #2.
- #17 merged Nov 24, 2:55 PM PT. Drizzle schema, Postgres invariants, `claimsVisibleTo()`, PGlite + real-Postgres tests, drizzle-kit env loader. Closed #3.
- #18 merged Nov 24, ~3:11 PM PT as 0cdbfc5. Design system and furoshiki unwrap tile, `/dev/ui` gallery. Closed #10 (confirmed closed 3:37 PM PT).
- #20 merged Nov 24. Added this file.
- #21 merged Nov 24 as 0b450e7. Smoke test matches the h1 exactly. Codex APPROVED on 7aa8a12, all four checks green. Closed #19.
- #22 merged Nov 24. HANDOFF update.
- #23 merged Nov 24, ~4:58 PM PT as 7651e27, with Derek's explicit OK. Auth.js Google sign-in, database sessions, `getCurrentUser()` / `getCurrentMember(familyId)`, test-only Credentials (AUTH_TEST_MODE=1 and not production), `safeCallbackPath`, placeholder `/join/[token]`. Two Codex fix rounds (test DB isolation, callback validation, no-JS invite callback); APPROVED on 451fb66. Closed #4. Derek still needs to create the Google OAuth client and set `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (never `AUTH_TEST_MODE` in Vercel).
- #24 merged Nov 24. HANDOFF update.
- #25 merged Nov 24, ~6:05 PM PT as a795688, with Derek's explicit OK (stores member personal data). Create family, invite link with reset, `/join/[token]` flow, zod on every action, membership checks on every family read. One fix round: join/reset deadlock (reset now locks the family row `FOR NO KEY UPDATE`), proven on real Postgres. Closed #5.
- #26 merged Nov 24, ~6:35 PM PT as 536a7a9. `/my-list` editor, shared `itemInput` zod schema, http(s)-only normalized URLs, integer `priceCents`, owner-only `canEditList` (src/items/can-edit-list.ts) with a seam for #6. One fix round: a slow save closed a newer sheet and lost its draft. Closed #7.
- #29 merged Nov 24. HANDOFF update.
- #32 merged Nov 24 as 1366bc4. Real-Postgres test teardown waits for every pg client to close before `drop database ... with (force)`, fixing flaky unhandled 57P01 errors in Unit tests. Shared helper src/db/test-postgres.ts. Closed #31.
- #30 merged Nov 24 as 2c631c3. `openSharedPglite(dataDir)` keeps one PGlite per real filesystem directory per process (registry on globalThis, realpath-canonicalized, evicted on close), so Proxy, pages and route handlers share one local DB under `next dev`. Closed #28.
- #27 merged Nov 24, ~7:35 PM PT as 38de847. Family home `/` (my card first, kid badge, wish counts, invite link) and `/members/[memberId]` via the single `getListView` DTO (no claims; the #9 seam). Denied member ids get a real 404 through `src/proxy.ts`, because with cacheComponents the page shell commits a 200 before notFound(). Member ids are parsed to lowercase at the boundary. Three fix rounds plus reconciliation onto #30. Closed #8.
- #33 merged Nov 24, ~7:55 PM PT as eb41fcf, with Derek's explicit OK (removing a kid deletes data). `/kids` add, rename and remove; `/members/[memberId]/edit` reuses the #7 editor; `canEditList` takes only an adult actor (owner or the kid's manager). One fix round plus a follow-up check of the main merge. Closed #6.
- #34 merged Nov 24. HANDOFF update.
- #36 merged Nov 24 as 1ea696c. `items.seq` identity column orders wishes by insertion (migration 0002 with backfill). Closed #35.
- #37 merged Nov 24 as 050ad1f, with Derek's OK. Claim/unclaim with server-side redaction: `getListView` → `redactForViewer`, separate owner/viewer DTOs, owner items built from a field allowlist, one claim per wish via the unique constraint. Verified on a production build. Closed #9.
- #39 merged Nov 25 as ec7a4b1, with Derek's sign-off on the look. M1 polish batch (8 items incl. /kids entry point, header at 390px, flaky gift-tap root cause). One fix round. Closed #14.
- #38 merged Nov 25 as e3afde0. `pnpm verify` + .claude/skills/verify-gift-app (13 steps x 2 viewports). Writes each run into a fresh timestamped dir, never deletes. Two fix rounds (attack-the-premise on artifact deletion). Closed #11.
- #40 merged Nov 25 as 38966c5, with Derek's OK. Deploy prep: docs/deploy.md, src/env.ts (phase-based AUTH_TEST_MODE rejection, value-free errors), scripts/vercel-build.mjs (migrates production only, over DATABASE_URL_UNPOOLED), `pnpm smoke:prod`. Refs #12.
- #44 merged Nov 25 as 9c718b8. `data-testid="add-wish"` so verify doesn't depend on button copy. Closed #41.
- #45 merged Nov 25 as 6b21e5c, with Derek's OK (CI change). Advisory `Verify (non-required)` CI job. Closed #42.
- Derek deployed to Vercel + Neon on Nov 25. `pnpm smoke:prod https://gift-app-tan.vercel.app` passes (posted on #12).
- #46 merged Nov 25 as bc43941, with Derek's OK. DB driver is `pg` + `drizzle-orm/node-postgres` + Vercel `attachDatabasePool` (Neon's guidance for Fluid compute); one pool per DATABASE_URL per process on globalThis; sanitized idle-error listener; `pnpm db:migrate` uses the unpooled URL; neon.ts from `neon init`. Proven on Neon branch `dev` (expires Dec 2). Production redeployed and smoke passed after merge.
- #43 merged Nov 25 as 814d4f2, with Derek's OK (test-auth rule). Resume-ready README + demo seed (fresh DB only, idempotent, refuses in production). #48 merged as 9422956: README live-demo link. Closed #13. M1 done except #12's sign-in screenshots.
- Nov 25: Google sign-in failed with `redirect_uri_mismatch`; the OAuth client lacked the production redirect URI (docs/deploy.md step 7). Derek added it; sign-in works on PC.

### M2: Everyday use (closed Nov 27)

Picked by Derek Nov 25 after first production use. Every merge had Codex APPROVED on the head, all checks green, Derek's OK, and `pnpm smoke:prod` after deploy.

- #55 merged Nov 26 as 1d1eb14. Link autofill (name, price, picture) via `src/links/`: resolve-then-connect to the vetted IP, per-hop redirect checks, 5 s / 1 MB caps, single-pass HTML scanner, one DB rate-limit counter row per user (30/10 min). Migration 0003. Closed #51.
- #54 merged as 326fa25. `/account`: email, family, rename, sign out; header Account link; phone header spacing tightened to fit 375 px. Closed #49.
- #57 merged as cddb663. Top wish (`items.priority`), priority-then-seq order, row grid flow so Top wishes read first. Migration 0004. Closed #53.
- #62 merged Nov 27 as 31b7074. Mark bought, group gifts (chip in, no amounts; contributors as rows on the single claim), `/shopping`. Claim actions bind to the displayed claim id; contributor names read in one statement. Owner redaction re-proven. Migrations 0005–0006. Closed #52 (Derek folded group gifts in).
- #58 merged Nov 27 as 81e9731 after 5 review rounds. Leave family, creator-only remove, last-adult family deletion with typed name, creator handoff, `families.created_by` (migration 0007, backfilled with earliest adult). Premise change in round 3 (see Gotchas: family lock). Round 4 made deletion safe against a previous-release join during rollout. Closed #50.
- #61 merged Nov 27 as 8b3fc87. Bulk import with per-draft approval (server-side `wish_drafts`), separate batch rate limit (100/h, all-or-nothing), `/add?url=`, Android share target manifest, iPhone Shortcut steps at `/help/share`. Migration 0008. Closed #59.
- #63 merged Nov 27 as 15e2d27. M2 polish: not-found page, kid editor stale-bookmark 404, long names wrap, leave-kept notice, busy sheets keep focus, docs-drift test. Closed #56.

### Brand: Under Wraps (Nov 27–29)

- #68: the name "Under Wraps" (`APP_NAME` in `src/config/app.ts`) and the icon plumbing. Closed #65.
- #70: the "Their Cloth" DESIGN.md, mockups and bundle icon.
- #72: the Their Cloth foundation (tokens, type, cloths, primitives, app shell, family home rows with giver-only "still open" counts). Closed #66.
- #76: wish bundles, the untie, and the giver and owner list screens. The owner bundle can't take claim fields, and `ownerMarkup.test.tsx` checks the owner markup is byte-identical. Closed #71.
- #80: shopping, kids and help/share restyle.
- #81: add-wish sheet and batch import restyle.
- #83: the opened wish's group block. Contributors are shown in their own cloths, computed on the server, with no member ids sent to the client. Closed #77.
- #78: instant navigation. Changes:
  - loading skeletons with a named `role=status`;
  - request-scoped `cache()` and parallel reads;
  - a family-scoped single-SQL member lookup;
  - `FreshOnReturn`, which refreshes once after Back/Forward through `onRouterTransitionStart` in `src/instrumentation-client.ts`;
  - a 30 s pool idle timeout;
  - no server caches; a source scan forbids them.

  Member pages got about 2× faster. Closed #75.

- #79: E2E seeds families directly through the test-only `POST /test/seed-family`. It accepts `@example.test` addresses and JSON bodies only. A request with an `Origin` header must be same-origin; one with no `Origin`, which is what the e2e helper sends, is allowed. In production, the handler returns 404, and a signed-out request is redirected to sign-in by the proxy before reaching it. CI E2E went from 18m25s to about 11.5 min at the time. Closed #73.
- #82: CI trim (see Stack).
- #74: README and PRODUCT.md point at the new domain.
- #84: the Impeccable audit (17/20; 4 P1s fixed: the no-picture title, the Close ring, dark selection, and `--ring` by surface). Closed #67.
- #86: the P2 fixes Derek picked (edit focus, "Name's list" tab titles, the sign-in h1, the quiet Remove button, the Settings band, rail and odd-row layout, the Close hover). Closed #85.

## Open work and next tickets

1. #87: the help page's inline-link focus outline crosses neighbouring text at 390px. Small, unassigned.
2. #60 M3 design: family agent (Fable architect review). **Waiting on Derek's decisions:**
   - ship AI extraction;
   - provider;
   - consent;
   - kid names;
   - caps;
   - an Anthropic key with a spend limit;
   - previews off.

   Then file tickets A–F under milestone "M3: Family agent". A (fixture corpus, $0 intake wins) and D (routing without AI) need no AI and can start first.

3. #12 Deploy. Sign-in works on PC. To close it, Derek signs in on phone and laptop and posts screenshots on #12 (docs/deploy.md step 8).
4. Derek's own items:
   - rename the Google OAuth consent screen to Under Wraps and upload the logo;
   - add underwraps-family.vercel.app to the OAuth client (done, since sign-in works);
   - optionally buy a custom domain via Cloudflare Registrar, DNS-only to Vercel.
5. Dec 2: Actions minutes reset. Re-run CI on main, confirm the #82 workflow behaves, and drop the local-proof rule.
6. Optional: the Impeccable skill has v4.12.0 available (`npx impeccable update`). That's a PC change, so it needs Derek's OK.

Also open, not build tickets:

- #1 Design brief. Source of truth; keep open.
- #15 Later list. Still out: multiple families per user + switcher, notifications, multiple events/years, real name + branding, co-managers, transferring kid management, custom domain, account deletion, native iOS app. Needs Derek's OK to pull anything in.

GitHub Projects: checked Nov 24 with a `project`-scoped token. No Projects board is linked to the repo, and issues have no project items, so there is no Backlog / In review / Done field to set. The in-progress marker is an issue comment starting "In progress:" plus the table at the end of this file.

## Process

- Claude implements in T3 Code on Derek's PC: claude-opus-5-5 effort high for features, claude-sonnet-5-5 effort high for chores, claude-haiku-5-5 effort low for watchers.
- Codex reviews with gpt-6.2-astra, reasoningEffort high (gpt-6.2-sol crashed ChatGPT sharing). **Since Nov 29 (Derek's call), reviews run as T3 Codex threads:** `delegate_task` with target `{providerInstanceId: "codex", model: "gpt-6.2-astra", options: {reasoningEffort: "high"}}`.
  - The brief names the review worktree as the working directory and forbids commits, pushes and GitHub posts.
  - The coordinator posts the result as the one VERDICT comment.
  - Fallback if T3 Codex 400s and killing the stale app-server (Derek's OK) doesn't fix it: `codex exec -m gpt-6.2-astra -c model_reasoning_effort=high -c features.multi_agent=false --dangerously-bypass-approvals-and-sandbox -o <out.md> - < <brief.md>` in the background, in the worktree.
- Review worktrees are `gift-app-review` and `gift-app-review2`. Before each review, reset to the PR head (`git checkout --detach <sha>`) and reinstall if the lockfile changed. Briefs list ports other sessions use, so servers don't collide.
- Up to about 5 parallel Claude implementer threads worked (a `/pstack:swarm` run on Nov 28). Machine load then made local suites slow; keep it at 3–5. Codex threads don't count toward the limit.
- Small scope updates to a running implementer go by `t3_thread_send` (steer); reviews and fix rounds are always fresh delegates.
- Each PR: Claude opens the PR with a proof comment (tests shown failing on a broken variant, then passing). The Codex delegate returns a verdict starting `VERDICT: APPROVED` or `VERDICT: CHANGES REQUESTED`, with blockers backed by failing runs. The coordinator posts it as the PR's one VERDICT comment.
- Fix rounds go to a fresh thread with the original brief plus all findings. Branch `fix/N-rX` from `origin/<pr-branch>`, push with `git push origin HEAD:<pr-branch>`. Reusing an existing branch name fails in T3.
- After two failed fixes on the same premise, attack the premise (pstack principle-attack-the-premise) and cut scope.
- Name pstack skills in briefs: architect, principle-prove-it-works, principle-fix-root-causes, principle-test-behavior-not-implementation, swarm for fuzzing bigger changes, blast-radius for risky PRs.

## Gotchas

- Codex review briefs must say single-agent, no subagents, no code-review skill. ChatGPT sharing rejects that feature.
- Commands get 5-minute timeouts, CI=1, no servers in the foreground.
- Write multi-step PowerShell to .ps1 files and run with -File. Never -EncodedCommand. Bitdefender flagged Codex review scripts that used -EncodedCommand + hidden Start-Process + curl to localhost as Heur.BZC.Boxter (Nov 24, ~1:49 PM PT). Those were build-and-check steps, not malware.
- After a merge, open PRs may conflict on package.json. Merge main in with a merge commit, no force-push, and regenerate pnpm-lock.yaml (`pnpm install --no-frozen-lockfile`, then confirm `--frozen-lockfile` passes). Do not hand-merge the lockfile.
- AGENTS.md is the Next.js-generated agent rules file. There is no CLAUDE.md on main.
- Codex CLI reviews can run past 2 hours if allowed to run every suite. Brief them to rely on CI for full suites, run only targeted probes, never create extra worktrees, and leave no node processes. Wrap with `timeout`. Clean up orphaned review servers (`Get-CimInstance Win32_Process` filtered by worktree path) and delete leftover worktrees with `cmd /c rmdir /s /q` so pnpm junctions aren't followed.
- Agents twice overwrote a PR body from a stale temp file. Briefs say: write PR bodies from a fresh file.
- Neon CLI (9.9.10) and Vercel CLI (66.6.0) are installed globally and signed in on Derek's PC. The Vercel plugin and MCP were added for Claude Code (MCP needs Derek's OAuth via /mcp). The Neon working checkout is `C:\Users\Derek\source\repos\gift-app-neon`; its .env.local points at the Neon `dev` branch. Never print connection strings.
- T3 Codex delegates failing with HTTP 400 "Bad Request" on every prompt (even a one-word ping) while `codex exec` works: the shared T3 `codex.exe app-server` (command line has `openai_token_sharing`) went stale. Killing that one process (a PC change, so ask Derek first) fixes it; T3 respawns it on the next Codex task. Seen Nov 24, ~3:58 PM PT, and again ~5:15 PM PT, about an hour after a restart. That's why reviews moved to the CLI.
- Stacked PRs: when the base PR squash-merges, merge origin/main into the stacked branch with a merge commit so its diff shows only its own change. Expect add/add conflicts in README.md; keep both sections.
- Codex's final message can include made-up links (e.g. `#issuecomment-new`). Check links before posting the verdict.
- **Family lock (since #58).** Every write inside a family locks its `families` row first through `src/family/lock.ts`: ordinary writes (claims, wishes, drafts, renames) `FOR SHARE`; membership changes (join, leave, remove, kids, manager links, invite reset) `FOR NO KEY UPDATE`; family deletion `FOR UPDATE`. Then recheck with plain reads, then write. Wish and draft writes use `withEditableList`; claim writes `asFamilyAdult`. A test-only trigger rejects family-table writes without the right lock and `src/family/lock.test.ts` scans for new writers. Per-row lock ordering was tried for three rounds and kept deadlocking via cascades; don't go back to it.
- Parallel PRs that add migrations collide on the number. Whoever merges second: merge main, delete its own migration + snapshot, restore main's journal, `pnpm db:generate`, carry any hand-written backfill over verbatim, then Prettier the drizzle/meta files (CI's format check failed once on raw generated JSON).
- A T3 server restart cancels background shell tasks but not a running `codex exec`; check the review log's mtime and wait on the output file instead of restarting.
- Never cache `.next/cache` (or `.next/cache/turbopack`) in CI. Turbopack's `.sst` tables embed the build's `encryption.key` and preview-mode keys (found in #82 review).
- The coordinator doesn't write feature code. The auto-mode permission classifier blocked a coordinator edit to `MyListEditor.tsx`. Even one-line fixes go to an implementer.
- Stacked PRs: retarget them to `main` (`gh pr edit N --base main`) right after the base merges. Then check `git merge-tree` against main before merging.
- When a delegate's turn ends mid-run ("waiting for that run to finish"), resume it with `t3_thread_send` and tell it to finish and push.
- Layout-shift checks must cover more than 390 and 1440. #78 found shifts at 360, 590 and 899px. The member band reserves a minimum title height with a font floor of 24 px on phones and 36 px on desktop; see DESIGN.md.

## Merge policy

Merge only with an APPROVED review: the `VERDICT: APPROVED` comment, covering the current head or a follow-up check of later merge-only commits. All four CI checks must also be green on the current head. Never merge with failing or missing checks.

**Until Dec 2, 2026 (Actions minutes out; Derek's call on Nov 29):** a Codex full local run on the PR head counts as green CI. It covers lint, format, typecheck, build, all unit tests on throwaway Postgres 15, the full e2e at `--workers=2` in batches, and `pnpm verify`. Codex posts the totals in its VERDICT.

**Standing merge OK (Derek, Nov 28):** the coordinator merges approved, green PRs without asking. Exception: a PR touching a risky category still waits for Derek's explicit OK. The risky categories are auth, payments, data deletion, secrets, CI or branch-protection changes, deploy config, PC changes, and family members' personal data (schema or data changes, not UI that only reads it). After each merge, run `pnpm smoke:prod https://underwraps-family.vercel.app` once Vercel's deploy succeeds.

## Scope guard

New ideas go on the Later list (#15) and need Derek's OK to pull into a milestone. UI/UX nits get batched into one polish ticket per milestone (#14 for M1, #56 for M2). Do not expand feature tickets to absorb either.

## Coordination

Grok Bot's Gift App Chief of Staff also coordinates this repo. Whoever starts an item marks it in progress before launching a thread; the other skips that item and records the change here.

There is no in-progress label (labels in use: m1, m2, m3, feature, chore, infra, design, polish, later, needs-derek-ok, plus GitHub defaults). Until one exists, mark an item with an "In progress:" issue comment and the table below. Do not invent a label without noting it here.

Never store API keys or secrets in the repo, and never print them.

## In progress right now

Nothing.

- The brand milestone is done except #87.
- M3 waits on Derek's #60 decisions.
- No Claude threads, Codex reviews or watched PRs are running.
