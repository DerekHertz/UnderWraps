import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { accounts, sessions, users } from "@/db/schema";
import { DEMO_ADULTS } from "@/seed/data";
import {
  LinkedAccountError,
  TEST_PROVIDER_ID,
  isE2eEmail,
  isTestAuthEnabled,
  isTestEmail,
  testAuthConfig,
} from "./test-mode";

/** Case and whitespace variants of allowed addresses: each must be refused as submitted. */
const VARIANTS = [
  "Opal.Marigold@example.com",
  "OPAL.MARIGOLD@EXAMPLE.COM",
  " opal.marigold@example.com",
  "opal.marigold@example.com ",
  "\topal.marigold@example.com",
  "opal.marigold@example.com\n",
  "Ruth@example.test",
  "ruth@EXAMPLE.TEST",
  " ruth@example.test",
  "ruth@example.test ",
  "ruth@example.test\n",
  "ru th@example.test",
];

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
      ...VARIANTS,
    ]) {
      expect(isTestEmail(email), email).toBe(false);
    }
  });
});

describe("isE2eEmail", () => {
  it("accepts e2e users only: not the demo seed's adults, nor anything isTestEmail refuses", () => {
    expect(isE2eEmail("ruth@example.test")).toBe(true);
    expect(isE2eEmail("ann-phone-1732500000000@example.test")).toBe(true);
    for (const { email } of DEMO_ADULTS) expect(isE2eEmail(email), email).toBe(false);
    for (const email of ["someone@example.org", "someone@sub.example.test", "", ...VARIANTS]) {
      expect(isE2eEmail(email), email).toBe(false);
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
    const [provider] = testAuthConfig(db, 60).providers as unknown as [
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

  /** The jwt callback as Auth.js calls it right after a test sign-in: it opens the session. */
  function issueSession(user: { id: string }) {
    const { jwt } = testAuthConfig(db, 60).callbacks!;
    const params = { token: {}, user, account: { provider: TEST_PROVIDER_ID } };
    return jwt!(params as unknown as Parameters<NonNullable<typeof jwt>>[0]);
  }

  it("opens a database session for a test user", async () => {
    const user = (await signIn({ email: "ruth@example.test", name: "Ruth" }))!;
    const token = await issueSession(user);
    const rows = await db.select().from(sessions);
    expect(rows).toEqual([expect.objectContaining({ userId: user.id })]);
    expect(token).toMatchObject({ sessionToken: rows[0].sessionToken });
  });

  it("issues no session when an account is linked after sign-in but before the session", async () => {
    const user = (await signIn({ email: DEMO_ADULTS[0].email, name: "Opal" }))!;
    // A Google sign-in links this address between authorize() and the jwt callback.
    await db.insert(accounts).values({
      userId: user.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "1234567890",
    });

    await expect(issueSession(user)).rejects.toThrow(LinkedAccountError);
    expect(await db.select().from(sessions)).toEqual([]);
  });

  it("refuses case and whitespace variants of allowed addresses, writing nothing", async () => {
    for (const email of VARIANTS) expect(await signIn({ email }), JSON.stringify(email)).toBeNull();
    expect(await db.select().from(users)).toEqual([]);
  });

  it("refuses an address outside the allowlist without writing anything", async () => {
    expect(await signIn({ email: "someone@example.com" })).toBeNull();
    expect(await signIn({ email: "someone@example.org" })).toBeNull();
    expect(await db.select().from(users)).toEqual([]);
  });
});
