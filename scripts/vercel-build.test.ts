import { describe, expect, it } from "vitest";
import { migrationUrl } from "./vercel-build.mjs";

const UNPOOLED =
  "postgresql://app_owner:not-a-real-password@ep-calm-sky-a1b2c3.us-east-2.aws.neon.tech/neondb";

describe("migrationUrl", () => {
  it("migrates a production deploy over the unpooled URL", () => {
    expect(migrationUrl({ VERCEL_ENV: "production", DATABASE_URL_UNPOOLED: UNPOOLED })).toBe(
      UNPOOLED,
    );
  });

  it("never migrates a preview, even one that holds the production URL", () => {
    expect(migrationUrl({ VERCEL_ENV: "preview", DATABASE_URL_UNPOOLED: UNPOOLED })).toBeNull();
    expect(migrationUrl({ VERCEL_ENV: "development", DATABASE_URL_UNPOOLED: UNPOOLED })).toBeNull();
  });

  it("fails without a recognized VERCEL_ENV instead of skipping the migration", () => {
    // Review of #40: with VERCEL_ENV unset the build exited 0 and never migrated.
    expect(() => migrationUrl({})).toThrow(/VERCEL_ENV/);
    for (const VERCEL_ENV of [undefined, "", "Production", "staging"]) {
      expect(() => migrationUrl({ VERCEL_ENV, DATABASE_URL_UNPOOLED: UNPOOLED })).toThrow(
        "VERCEL_ENV must be one of production, preview, development",
      );
    }
  });

  it("fails a production deploy that has no unpooled URL", () => {
    expect(() => migrationUrl({ VERCEL_ENV: "production", DATABASE_URL: UNPOOLED })).toThrow(
      "DATABASE_URL_UNPOOLED is required on a production deploy",
    );
  });
});
