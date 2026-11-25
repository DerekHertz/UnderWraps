import { eq } from "drizzle-orm";
import type { Adapter } from "next-auth/adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { accounts, users } from "@/db/schema";
import { DEMO_ADULTS } from "@/seed/data";
import { isTestAuthEnabled, isTestEmail, testAuthConfig } from "./test-mode";

describe("isTestEmail", () => {
  it("accepts e2e users and the demo seed's six adults", () => {
    expect(isTestEmail("ruth@example.test")).toBe(true);
    expect(isTestEmail("ann-phone-1732500000000@example.test")).toBe(true);
    for (const { email } of DEMO_ADULTS) expect(isTestEmail(email), email).toBe(true);
  });

  it("refuses every other address, including look-alikes and other example.com users", () => {
    for (const email of [
      "someone@example.org",
      "someone@example.net",
      "someone@example.com",
      "ivy.marigold@example.com",
      "someone@example.com.example.org",
      "someone@example.org?@example.test",
      "someone@notexample.test",
      "someone@sub.example.test",
      "opal.marigold@sub.example.com",
      "@example.test",
      "",
    ]) {
      expect(isTestEmail(email), email).toBe(false);
    }
  });
});

describe("isTestAuthEnabled", () => {
  it("is never on in production", () => {
    expect(isTestAuthEnabled({ AUTH_TEST_MODE: "1", NODE_ENV: "production" })).toBe(false);
    expect(isTestAuthEnabled({ AUTH_TEST_MODE: "1", NODE_ENV: "development" })).toBe(true);
    expect(isTestAuthEnabled({ NODE_ENV: "development" })).toBe(false);
  });

  it("is never on in a production build, whatever NODE_ENV says", () => {
    for (const NODE_ENV of ["development", "test", undefined]) {
      expect(
        isTestAuthEnabled({ AUTH_TEST_MODE: "1", NODE_ENV, GIFT_PRODUCTION_BUILD: "1" }),
        String(NODE_ENV),
      ).toBe(false);
    }
  });
});

describe("test sign-in", () => {
  let db: PgliteDb;
  beforeEach(async () => {
    db = await createTestDb();
  });
  afterEach(async () => {
    await db.$client.close();
  });

  /** The Credentials provider's own authorize(), as Auth.js calls it with the form's fields. */
  function signIn(fields: Record<string, string>) {
    const [provider] = testAuthConfig(db, {} as Adapter, 60).providers as unknown as [
      { options: { authorize(input: Record<string, string>): Promise<{ id: string } | null> } },
    ];
    return provider.options.authorize(fields);
  }

  it("signs in a fake user, creating them on first use", async () => {
    const user = await signIn({ email: "ruth@example.test", name: "Ruth" });
    expect(user).toMatchObject({ email: "ruth@example.test", name: "Ruth" });
    expect(await signIn({ email: "ruth@example.test", name: "Ruth" })).toMatchObject({
      id: user!.id,
    });
  });

  it("refuses a user with a linked Google account, and leaves their row alone", async () => {
    const email = DEMO_ADULTS[0].email;
    const [linked] = await db.insert(users).values({ email, name: "Real Person" }).returning();
    await db.insert(accounts).values({
      userId: linked.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "1234567890",
    });

    expect(await signIn({ email, name: "Impostor" })).toBeNull();
    const [after] = await db.select().from(users).where(eq(users.id, linked.id));
    expect(after.name).toBe("Real Person");
  });

  it("refuses an address outside the allowlist without writing anything", async () => {
    expect(await signIn({ email: "someone@example.com" })).toBeNull();
    expect(await signIn({ email: "someone@example.org" })).toBeNull();
    expect(await db.select().from(users)).toEqual([]);
  });
});
