import { z } from "zod";

/** The process environment, as Node hands it over. */
export type RawEnv = Readonly<Record<string, string | undefined>>;

/**
 * Production is a Vercel production deploy (VERCEL_ENV=production), the same test getDb() uses.
 * NODE_ENV=production alone is not enough: CI e2e and `pnpm smoke:local` run `next start` on
 * PGlite with no Google client, on purpose.
 */
const IN_PRODUCTION = "in production (VERCEL_ENV=production)";

// Empty counts as unset: Next.js never overrides a variable that is already set, so the e2e
// config sets "" to mean "unset, whatever the .env files say".
const unsetIfEmpty = (value: unknown) => (value === "" ? undefined : value);
const optional = (schema: z.ZodType) => z.preprocess(unsetIfEmpty, schema.optional());
const required = (schema: z.ZodType) => z.preprocess(unsetIfEmpty, schema);
const absent = (why: string) =>
  z.preprocess(unsetIfEmpty, z.undefined({ error: `must not be set ${why}` }));

const requiredString = z.string({ error: `is required ${IN_PRODUCTION}` });
const postgresUrl = z.url({
  protocol: /^postgres(ql)?$/,
  error: (issue) =>
    issue.input === undefined
      ? `is required ${IN_PRODUCTION}`
      : "must be a postgresql:// connection string",
});

const base = z.object({
  NODE_ENV: optional(z.enum(["development", "production", "test"])),
  VERCEL_ENV: optional(z.enum(["production", "preview", "development"])),
  DATABASE_URL: optional(postgresUrl),
});

const production = {
  DATABASE_URL: required(postgresUrl),
  AUTH_SECRET: required(
    requiredString.min(
      32,
      "must be at least 32 characters (docs/deploy.md shows how to generate one)",
    ),
  ),
  AUTH_GOOGLE_ID: required(requiredString),
  AUTH_GOOGLE_SECRET: required(requiredString),
  GIFT_DEV_UI: absent(`${IN_PRODUCTION}: it builds the /dev design gallery into the app`),
};

const productionBuild = {
  AUTH_TEST_MODE: absent("when NODE_ENV=production: it turns on the test-only sign-in"),
};

function schemaFor(env: RawEnv) {
  return base.extend({
    ...(env.NODE_ENV === "production" ? productionBuild : {}),
    ...(env.VERCEL_ENV === "production" ? production : {}),
  });
}

/**
 * Checks the environment the server starts with and throws one error naming every problem, so a
 * misconfigured deploy fails at boot instead of on some later request. Messages name variables,
 * never their values: the error goes to deploy logs.
 */
export function assertValidEnv(env: RawEnv): void {
  const result = schemaFor(env).safeParse(env);
  if (result.success) return;
  const problems = result.error.issues.map((issue) => `- ${issue.path.join(".")} ${issue.message}`);
  throw new Error(
    ["Invalid environment. Fix these and redeploy (see docs/deploy.md):", ...problems].join("\n"),
  );
}
