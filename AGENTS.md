# Working boundary

Keep work within the requested task and preserve unrelated changes.
Do not publish, merge, deploy, change machine settings, or use shared production data without the user's authorization.
Use disposable local data for checks. Never expose secrets.
Report observed results and limitations. A passing check supports only the behavior it exercised.

Derek handles production secrets. Get his explicit authorization for auth, payments, deletion, secrets, CI/branch protection, deployment or machine changes, and family members' personal-data changes. Use throwaway local databases; never write a shared database or operate the installed PostgreSQL service.

For UI verification, read `.claude/skills/verify-gift-app/SKILL.md`. For deployment or production backfill, read `docs/deploy.md`. M3/AI work (issue #60) is held: do not start it until Derek decides the provider, consent, kid names, caps and API key/spend limit.

For CI changes, keep `.next/cache` out of caches. For public copy, do not invent testimonials, user counts, press or reviews.
