# Working boundary

Keep work within the requested task and preserve unrelated changes.
Merge a PR on your own once all required checks and reviews are green, never with failing or missing checks. Publishing, machine-setting changes and shared production data still need the user's authorization.
Use disposable local data for checks. Never expose secrets.
Report observed results and limitations. A passing check supports only the behavior it exercised.

Derek handles production secrets. Get his explicit authorization for auth, payments, data deletion, secrets, and anything touching family members' personal data. Use throwaway local databases; never write a shared database or operate the installed PostgreSQL service.

<!-- rule: ui-verify-surface = preview -->

For UI verification, read `.claude/skills/verify-gift-app/SKILL.md`. The family is using the app: deploy to a Vercel preview, smoke test that preview, then promote it to production, with a rollback ready and DB migrations backward-compatible. For deployment or production backfill, read `docs/deploy.md`. M3/AI work (Linear DER-66) is held: do not start it until Derek decides the provider, consent, kid names, caps and API key/spend limit.

For CI changes, keep `.next/cache` out of caches. For public copy, do not invent testimonials, user counts, press or reviews.
