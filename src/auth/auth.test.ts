import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { FamilyId, MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { accounts, members, sessions, users } from "@/db/schema";
import { addAdult, createFamily } from "@/db/test-fixtures";
import { signOutToSignIn } from "./actions";
import { authAdapter } from "./adapter";
import { buildAuthConfig } from "./config";
import { getCurrentMember, getCurrentUser } from "./current";
import type { AuthEnv } from "./test-mode";

// Every query in this suite, Auth.js's own included, goes to a fresh in-memory database: never the
// one DATABASE_URL or PGLITE_DATA_DIR points at.
vi.mock("@/db", async (importOriginal) => {
  const { createTestDb } = await import("@/db/pglite");
  const testDb = createTestDb();
  return { ...(await importOriginal<typeof import("@/db")>()), getDb: () => testDb };
});

// The request is the only thing faked: auth() reads the session cookie from next/headers, then
// Auth.js looks the session up in the real (PGlite) database through our adapter.
let requestCookie = "";
vi.mock("next/headers", () => ({
  // Next.js always sets x-forwarded-proto; over http the cookie has no __Secure- prefix.
  headers: async () =>
    new Headers({ host: "localhost:3000", "x-forwarded-proto": "http", cookie: requestCookie }),
  // signOut() clears the cookie through this jar; the response cookie itself isn't under test.
  cookies: async () => ({ set: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

vi.stubEnv("AUTH_SECRET", "unit-test-only-not-a-secret");

let db: PgliteDb;
beforeAll(async () => {
  db = (await getDb()) as PgliteDb;
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(() => {
  requestCookie = "";
});

/** The kinds of sign-in the config offers: Google is "oidc", the test provider "credentials". */
function providerTypes(env: AuthEnv) {
  return buildAuthConfig({ db, env }).providers.map(
    (p) => (typeof p === "function" ? p() : p).type,
  );
}

/** Opens a database session for the member's user; the request now carries its cookie. */
async function signInAs(memberId: MemberId) {
  const [{ userId }] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.id, memberId));
  const sessionToken = await openSession(userId!);
  requestCookie = `authjs.session-token=${sessionToken}`;
  return { userId: userId!, sessionToken };
}

async function openSession(userId: string) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId, expires: new Date(Date.now() + 60_000) });
  return sessionToken;
}

async function sessionTokensOf(userId: string) {
  const rows = await db
    .select({ token: sessions.sessionToken })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return rows.map((r) => r.token);
}

describe("test-only credentials provider", () => {
  it("test credentials provider is disabled when NODE_ENV=production", () => {
    expect(providerTypes({ NODE_ENV: "production", AUTH_TEST_MODE: "1" })).toEqual(["oidc"]);
  });

  it("test credentials provider is disabled in a production build, whatever NODE_ENV is", () => {
    for (const NODE_ENV of ["test", "development", undefined]) {
      expect(
        providerTypes({ NODE_ENV, AUTH_TEST_MODE: "1", GIFT_PRODUCTION_BUILD: "1" }),
        String(NODE_ENV),
      ).toEqual(["oidc"]);
    }
  });

  it("test credentials provider is disabled when AUTH_TEST_MODE is unset", () => {
    expect(providerTypes({ NODE_ENV: "development" })).toEqual(["oidc"]);
    expect(providerTypes({ NODE_ENV: "test" })).toEqual(["oidc"]);
    expect(providerTypes({ NODE_ENV: "development", AUTH_TEST_MODE: "true" })).toEqual(["oidc"]);
  });

  it("is enabled only with AUTH_TEST_MODE=1 outside production", () => {
    expect(providerTypes({ NODE_ENV: "development", AUTH_TEST_MODE: "1" })).toEqual([
      "oidc",
      "credentials",
    ]);
  });
});

describe("getCurrentUser / getCurrentMember", () => {
  let familyA: FamilyId;
  let familyB: FamilyId;
  beforeEach(async () => {
    familyA = await createFamily(db, "Family A");
    familyB = await createFamily(db, "Family B");
  });

  it("are null when signed out", async () => {
    expect(await getCurrentUser()).toBeNull();
    expect(await getCurrentMember(familyA)).toBeNull();
  });

  it("are null for an expired session", async () => {
    const alice = await addAdult(db, familyA, "Alice");
    const { sessionToken } = await signInAs(alice.id);
    await db
      .update(sessions)
      .set({ expires: new Date(Date.now() - 1000) })
      .where(eq(sessions.sessionToken, sessionToken));
    expect(await getCurrentUser()).toBeNull();
    expect(await getCurrentMember(familyA)).toBeNull();
  });

  it("getCurrentMember returns null for a user not in the family", async () => {
    await addAdult(db, familyA, "Alice");
    const bob = await addAdult(db, familyB, "Bob");
    const { userId: bobUserId } = await signInAs(bob.id);

    expect((await getCurrentUser())?.id).toBe(bobUserId);
    expect(await getCurrentMember(familyA)).toBeNull();
  });

  it("getCurrentMember returns the member row for a user in the family", async () => {
    const alice = await addAdult(db, familyA, "Alice");
    const { userId: aliceUserId } = await signInAs(alice.id);
    // Alice is in a second family too: each family answers with its own row.
    const [aliceInB] = await db
      .insert(members)
      .values({ familyId: familyB, kind: "adult", userId: aliceUserId, displayName: "Al" })
      .returning();

    expect(await getCurrentMember(familyA)).toMatchObject({
      id: alice.id,
      familyId: familyA,
      userId: aliceUserId,
      kind: "adult",
      displayName: "Alice",
    });
    expect(await getCurrentMember(familyB)).toMatchObject({
      id: aliceInB.id,
      familyId: familyB,
      displayName: "Al",
    });
  });
});

describe("sign-out", () => {
  it("deletes only the session it was signed in with", async () => {
    const family = await createFamily(db, "Family A");
    const alice = await addAdult(db, family, "Alice");
    const { userId } = await signInAs(alice.id);
    const otherDevice = await openSession(userId);

    // signOut() ends in redirect(), which throws for Next.js to handle.
    await expect(signOutToSignIn()).rejects.toThrow("NEXT_REDIRECT");

    expect(await sessionTokensOf(userId)).toEqual([otherDevice]);
  });
});

describe("stored Google data", () => {
  it("keeps the Google id, name, email and image, and no OAuth tokens", async () => {
    const adapter = authAdapter(db);
    // What Auth.js hands the adapter on a first Google sign-in.
    const user = await adapter.createUser!({
      id: randomUUID(),
      name: "Grandma Ruth",
      email: "ruth@example.test",
      image: "https://lh3.example.test/ruth.png",
      emailVerified: null,
    });
    await adapter.linkAccount!({
      userId: user.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "109876543210",
      access_token: "ya29.fake",
      refresh_token: "1//fake",
      id_token: "eyJ.fake",
      expires_at: 1_900_000_000,
      token_type: "bearer",
      scope: "openid email profile",
      session_state: "fake",
    });

    const [account] = await db.select().from(accounts).where(eq(accounts.userId, user.id));
    expect(account).toEqual({
      userId: user.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "109876543210",
      refresh_token: null,
      access_token: null,
      expires_at: null,
      token_type: null,
      scope: null,
      id_token: null,
      session_state: null,
    });
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row).toEqual({
      id: user.id,
      name: "Grandma Ruth",
      email: "ruth@example.test",
      emailVerified: null,
      image: "https://lh3.example.test/ruth.png",
    });
  });
});
