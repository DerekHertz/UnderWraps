import { describe, expect, it } from "vitest";
import { assertValidEnv, type RawEnv } from "./env";

// Shaped like real values; none is a real credential.
const PRODUCTION: RawEnv = {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  DATABASE_URL:
    "postgresql://app_owner:not-a-real-password@ep-calm-sky-a1b2c3-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require",
  AUTH_SECRET: "not-a-real-secret-but-it-is-long-enough-0123456789",
  AUTH_GOOGLE_ID: "1234567890-fake.apps.googleusercontent.com",
  AUTH_GOOGLE_SECRET: "GOCSPX-not-a-real-secret",
};

function errorFor(env: RawEnv): string {
  try {
    assertValidEnv(env);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected assertValidEnv to throw");
}

describe("assertValidEnv", () => {
  it("accepts a complete production environment", () => {
    expect(() => assertValidEnv(PRODUCTION)).not.toThrow();
  });

  it("missing DATABASE_URL throws a readable error", () => {
    const message = errorFor({ ...PRODUCTION, DATABASE_URL: undefined });
    expect(message).toBe(
      [
        "Invalid environment. Fix these and redeploy (see docs/deploy.md):",
        "- DATABASE_URL is required in production (VERCEL_ENV=production)",
      ].join("\n"),
    );
  });

  it("AUTH_TEST_MODE is rejected when NODE_ENV=production", () => {
    // Any production server: a Vercel deploy, CI's e2e build, a local `next start`.
    for (const env of [PRODUCTION, { NODE_ENV: "production" }]) {
      expect(errorFor({ ...env, AUTH_TEST_MODE: "1" })).toContain(
        "- AUTH_TEST_MODE must not be set when NODE_ENV=production",
      );
    }
  });

  it("rejects GIFT_DEV_UI in production", () => {
    expect(errorFor({ ...PRODUCTION, GIFT_DEV_UI: "1" })).toContain(
      "- GIFT_DEV_UI must not be set in production",
    );
  });

  it("names every missing or malformed variable at once, and never prints a value", () => {
    const message = errorFor({
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      DATABASE_URL: "https://ep-calm-sky.neon.tech/not-a-real-password",
      AUTH_SECRET: "short-not-real",
    });
    expect(message.split("\n").slice(1)).toEqual([
      "- DATABASE_URL must be a postgresql:// connection string",
      "- AUTH_SECRET must be at least 32 characters (docs/deploy.md shows how to generate one)",
      "- AUTH_GOOGLE_ID is required in production (VERCEL_ENV=production)",
      "- AUTH_GOOGLE_SECRET is required in production (VERCEL_ENV=production)",
    ]);
    expect(message).not.toContain("not-a-real-password");
    expect(message).not.toContain("short-not-real");
  });

  it("treats an empty value as unset", () => {
    expect(errorFor({ ...PRODUCTION, AUTH_GOOGLE_ID: "" })).toContain(
      "- AUTH_GOOGLE_ID is required",
    );
    expect(() =>
      assertValidEnv({ ...PRODUCTION, AUTH_TEST_MODE: "", GIFT_DEV_UI: "" }),
    ).not.toThrow();
  });

  it("asks nothing of local dev, tests, CI's production build or a preview deploy", () => {
    for (const env of [
      {},
      { NODE_ENV: "development", AUTH_TEST_MODE: "1" },
      { NODE_ENV: "test" },
      // e2e: `next start` on PGlite with the dev gallery built in.
      { NODE_ENV: "production", DATABASE_URL: "", GIFT_DEV_UI: "1" },
      { NODE_ENV: "production", VERCEL_ENV: "preview" },
    ]) {
      expect(() => assertValidEnv(env), JSON.stringify(env)).not.toThrow();
    }
  });

  it("checks DATABASE_URL's shape wherever it is set", () => {
    expect(errorFor({ NODE_ENV: "development", DATABASE_URL: "neon.tech/db" })).toContain(
      "- DATABASE_URL must be a postgresql:// connection string",
    );
    expect(() =>
      assertValidEnv({ NODE_ENV: "development", DATABASE_URL: "postgres://localhost:5432/app" }),
    ).not.toThrow();
  });
});
