# Gift App — Coordinator HANDOFF

Snapshot: Tuesday, Nov 24, 2026, 7:56 PM PT (America/Los_Angeles). Repo: DerekHertz/gift-app.

main HEAD: eb41fcf, the squash merge of #33. Branch protection on main is off.

## Goal

Ship a usable holiday gift-giving app for large families by the end of the week of Nov 23, 2026. Milestone M1: Usable MVP is due Nov 29, 2026. After M1, grow in small milestones toward a public demo and a resume-ready README.

Done means merged, deployed, and the README and demo updated.

## Stack

Next.js 16 App Router, TypeScript strict, Tailwind 4, pnpm, Node ^22.13.0 (.nvmrc / engineStrict). ESLint, Prettier, Vitest, Playwright (Chromium projects phone 390×844 and laptop 1440×900, production server on port 3100). Neon Postgres + Drizzle; PGlite in tests. `db:generate` / `db:migrate` run through `scripts/drizzle-kit.mjs`, which loads `.env*` with `@next/env` `loadEnvConfig` (same order as `next dev`) so `.env.local` wins; don't run bare drizzle-kit. Auth.js Google. Vercel.

Required CI checks (workflow CI, exact job names): Lint, Typecheck, Unit tests (postgres:17 service, `TEST_POSTGRES_URL`), E2E (Playwright, Chromium).

Advisory CI job, not required: `Verify (non-required)` runs `pnpm verify` and uploads `verification-artifacts` (#42). It does not gate merges; making it required is Derek's call once it's stable.

## Design

Final direction: A + furoshiki. Present Pile palette (cobalt, butter, tomato on oat), compact family home, hanging tags, furoshiki cloth presents that untie on open, switchable Christmas layer. Source of truth: #1 Design brief. Approved mockups live on branch `design/mockups-r3` (c417efb) in `mockups/final-a-furoshiki/`. Leave #1 open as the design reference.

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

## Open work and next tickets

In order:

1. #9 Claim/unclaim with server-side claim redaction. In progress, branched from the #6 branch (0361b60, which includes #8). PR not open yet. Core privacy property: the owner's browser never receives claim data.
2. Then, inside the 3-Claude cap:
   - #11 Verification skill at phone and laptop sizes. Deps #4–#10.
   - #12 Deploy: Vercel + Neon production. needs-derek-ok. Deps #2, #3, #4; final deploy after #9. Derek links Vercel, Neon, and OAuth and enters secrets himself.
   - #13 README (resume-ready) + demo seed data (fake family only). Deps #9, #10, #11, #12.

Also open, not build tickets:

- #1 Design brief. Source of truth; keep open.
- #14 M1 polish batch. Batch UI/UX nits here, one polish ticket per milestone.
- #15 Later list. Out of M1: link previews with product images; notifications; marking gifts bought; multiple events or years per family; real app name + branding. Raised during M1 (add, don't build): co-managers for a kid, transferring kid management, removing members, custom domain. Needs Derek's OK to pull anything in.

GitHub Projects: checked Nov 24 with a `project`-scoped token. No Projects board is linked to the repo, and issues have no project items, so there is no Backlog / In review / Done field to set. The in-progress marker is an issue comment starting "In progress:" plus the table at the end of this file.

## Process

- Claude implements in T3 Code on Derek's PC: claude-opus-5-5 effort high for features, claude-sonnet-5-5 effort high for chores, claude-haiku-5-5 effort low for watchers.
- Codex reviews with gpt-6.2-astra, reasoningEffort high. (gpt-6.2-sol crashed ChatGPT sharing.) Since Nov 24 ~5:50 PM PT (Derek's call), reviews run through the `codex` CLI, not T3 Codex delegates. Use a dedicated worktree `C:\Users\Derek\source\repos\gift-app-review`, detached at the PR head with `pnpm install --frozen-lockfile` done. Run `codex exec -m gpt-6.2-astra -c model_reasoning_effort=high -c features.multi_agent=false --dangerously-bypass-approvals-and-sandbox -o <out.md> - < <brief.md>` in the background. Full access is approved by Derek for that worktree only; the workspace-write sandbox rejected every command on Windows. The brief forbids commits, pushes and GitHub posts. The coordinator posts the final message as the one VERDICT comment.
- Max 3 parallel Claude threads. Codex threads do not count.
- Each PR: Claude opens the PR with a proof comment (tests shown failing on a broken variant, then passing). Codex posts exactly one comment starting `VERDICT: APPROVED` or `VERDICT: CHANGES REQUESTED`, with blockers backed by failing runs.
- Fix rounds go to a fresh thread with the original brief plus all findings. Branch `fix/N-rX` from `origin/<pr-branch>`, push with `git push origin HEAD:<pr-branch>`. Reusing an existing branch name fails in T3.
- After two failed fixes on the same premise, attack the premise (pstack principle-attack-the-premise) and cut scope.
- Name pstack skills in briefs: architect, principle-prove-it-works, principle-fix-root-causes, principle-test-behavior-not-implementation, swarm for fuzzing bigger changes, blast-radius for risky PRs.

## Gotchas

- Codex review briefs must say single-agent, no subagents, no code-review skill. ChatGPT sharing rejects that feature.
- Commands get 5-minute timeouts, CI=1, no servers in the foreground.
- Write multi-step PowerShell to .ps1 files and run with -File. Never -EncodedCommand. Bitdefender flagged Codex review scripts that used -EncodedCommand + hidden Start-Process + curl to localhost as Heur.BZC.Boxter (Nov 24, ~1:49 PM PT). Those were build-and-check steps, not malware.
- After a merge, open PRs may conflict on package.json. Merge main in with a merge commit, no force-push, and regenerate pnpm-lock.yaml (`pnpm install --no-frozen-lockfile`, then confirm `--frozen-lockfile` passes). Do not hand-merge the lockfile.
- AGENTS.md is the Next.js-generated agent rules file. There is no CLAUDE.md on main.
- T3 Codex delegates failing with HTTP 400 "Bad Request" on every prompt (even a one-word ping) while `codex exec` works: the shared T3 `codex.exe app-server` (command line has `openai_token_sharing`) went stale. Killing that one process (a PC change, so ask Derek first) fixes it; T3 respawns it on the next Codex task. Seen Nov 24, ~3:58 PM PT, and again ~5:15 PM PT, about an hour after a restart. That's why reviews moved to the CLI.
- Stacked PRs: when the base PR squash-merges, merge origin/main into the stacked branch with a merge commit so its diff shows only its own change. Expect add/add conflicts in README.md; keep both sections.
- Codex's final message can include made-up links (e.g. `#issuecomment-new`). Check links before posting the verdict.

## Merge policy

Merge only with an APPROVED review (the `VERDICT: APPROVED` comment, covering the current head or a follow-up check of later merge-only commits) and all four CI checks green on the current head. Never merge with failing or missing checks.

Always wait for Derek's explicit OK on: auth, payments, data deletion, secrets, CI or branch-protection changes, deploys, PC changes, and anything touching family members' personal data.

There is no outstanding standing merge OK. One exception was granted: the docs PR that first adds this file merges on green CI.

## Scope guard

New ideas go on the Later list (#15) and need Derek's OK to pull into M1. UI/UX nits get batched into #14. Do not expand #4–#13 to absorb either.

## Coordination

Grok Bot's Gift App Chief of Staff also coordinates this repo. Whoever starts an item marks it in progress before launching a thread; the other skips that item and records the change here.

There is no in-progress label (labels in use: m1, feature, chore, infra, design, polish, later, needs-derek-ok, plus GitHub defaults). Until one exists, mark an item with an "In progress:" issue comment and the table below. Do not invent a label without noting it here.

Never store API keys or secrets in the repo, and never print them.

## In progress right now

Claude Chief of Staff session (Derek) owns these. Grok Bot won't launch #4 or later tickets while it runs.

| Item      | Owner                 | Started            | PR  | State        |
| --------- | --------------------- | ------------------ | --- | ------------ |
| #9 claims | Claude, opus-5-5 high | Nov 24, 7:45 PM PT | —   | implementing |
