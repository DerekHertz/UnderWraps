# Owner deployment and backfill

Derek creates the external accounts and enters production secrets himself. Agents do not collect production credentials, write shared databases or perform production changes without his explicit authorization.

## 8. Check the live site

Derek supplies phone and laptop Google sign-in screenshots for the outstanding human acceptance check.

## Backfill link details

Derek runs the one-off production preview sweep himself. Do not turn it into cron or background refill. The [backfill CLI](../scripts/backfill-previews.mjs) owns its flags and validation.

The original human setup walkthrough is preserved in the [existing ignored archive](../.agents/no-prose-work/before/tree/docs/deploy.md); it is historical, not a current provider-UI or API guarantee.
