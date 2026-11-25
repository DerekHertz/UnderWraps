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
    expect(migrationUrl({ DATABASE_URL_UNPOOLED: UNPOOLED })).toBeNull();
  });

  it("fails a production deploy that has no unpooled URL", () => {
    expect(() => migrationUrl({ VERCEL_ENV: "production", DATABASE_URL: UNPOOLED })).toThrow(
      "DATABASE_URL_UNPOOLED is required on a production deploy",
    );
  });
});
