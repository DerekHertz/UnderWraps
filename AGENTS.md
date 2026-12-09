# Working boundary

<!-- rule: task-scope = within-task -->

Keep work within the requested task and preserve unrelated changes.

<!-- rule: publish-needs-authorization = user -->

Publishing, machine-setting changes and shared production data still need the user's authorization.

<!-- rule: checks-use-disposable-data = local -->

<!-- rule: secrets = never-expose -->

Use disposable local data for checks. Never expose secrets.

<!-- rule: report-results = observed-only -->

Report observed results and limitations. A passing check supports only the behavior it exercised.

<!-- rule: production-secrets = agents-never -->

<!-- rule: family-data-authorization = explicit -->

Derek handles production secrets. Get his explicit authorization for auth, payments, data deletion, secrets, and anything touching family members' personal data.

<!-- rule: databases = throwaway -->

Use throwaway local databases; never write a shared database or operate the installed PostgreSQL service.

<!-- rule: ui-verify-skill = verify-gift-app -->

For UI verification, read `.claude/skills/verify-gift-app/SKILL.md`. The family is using the app.

<!-- rule: rollback-ready = required -->

<!-- rule: migrations-backward-compatible = required -->

For deployment or production backfill, read `docs/deploy.md`, with a rollback ready and DB migrations backward-compatible.

<!-- rule: ci-no-next-cache = excluded -->

For CI changes, keep `.next/cache` out of caches.

<!-- rule: public-copy = no-invented-social-proof -->

For public copy, do not invent testimonials, user counts, press or reviews.
