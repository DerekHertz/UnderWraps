// Vercel's build command (vercel.json): `next build`, then, on a production deploy only, apply
// pending migrations to Neon over its direct (unpooled) connection. See docs/deploy.md. Vercel
// only: a local build is `pnpm build`.
//
// A migration failure fails the build, so Vercel keeps serving the previous deployment. drizzle
// applies all pending migrations in one transaction, so a failure also leaves the schema as it was.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const VERCEL_ENVS = ["production", "preview", "development"];

/**
 * The database URL to migrate, or null to skip. Only a production deploy migrates: a preview
 * returns null before it looks at any URL, whatever its environment holds. A missing or unknown
 * VERCEL_ENV fails, so a production deploy can never skip its checks and migrations by losing it.
 */
export function migrationUrl(env) {
  if (!VERCEL_ENVS.includes(env.VERCEL_ENV)) {
    throw new Error(
      `VERCEL_ENV must be one of ${VERCEL_ENVS.join(", ")}. This build command runs only on Vercel, with "Automatically expose System Environment Variables" on (docs/deploy.md). Build locally with \`pnpm build\`.`,
    );
  }
  if (env.VERCEL_ENV !== "production") return null;
  if (!env.DATABASE_URL_UNPOOLED) {
    throw new Error(
      "DATABASE_URL_UNPOOLED is required on a production deploy: migrations run over Neon's direct connection (see docs/deploy.md).",
    );
  }
  return env.DATABASE_URL_UNPOOLED;
}

function run(args, env = process.env, failure = "") {
  const { status } = spawnSync(process.execPath, args, { stdio: "inherit", env });
  if (status === 0) return;
  if (failure) console.error(failure);
  process.exit(status ?? 1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Checked first, so a missing variable fails in seconds instead of after the build.
  let url;
  try {
    url = migrationUrl(process.env);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  const require = createRequire(import.meta.url);
  run([require.resolve("next/dist/bin/next"), "build"]);
  if (url) {
    console.log("Applying migrations (VERCEL_ENV=production)");
    // drizzle-kit can exit 1 without a message (a refused connection, for one), so say what failed.
    run(
      ["scripts/drizzle-kit.mjs", "migrate"],
      { ...process.env, DATABASE_URL: url },
      "Migrations failed, so this deploy stops and the previous one keeps serving. Check DATABASE_URL_UNPOOLED (docs/deploy.md).",
    );
  } else {
    console.log(`Skipping migrations: VERCEL_ENV is ${process.env.VERCEL_ENV}, not production`);
  }
}
