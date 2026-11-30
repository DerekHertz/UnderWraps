import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { FamilyId, InviteToken } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { invites, lists, members, sessions, users } from "@/db/schema";
import { getHome } from "@/lists/queries";
import { createFamily, joinFamily, resetInvite } from "./actions";
import { getInviteSettings, getJoinDecision, getMyFamily } from "./queries";

// Drives the family server actions and reads the way a request does: the session cookie is the
// only thing faked (as in src/auth/auth.test.ts), and every query goes to a fresh PGlite database.
vi.mock("@/db", async (importOriginal) => {
  const { createTestDb } = await import("@/db/pglite");
  const testDb = createTestDb();
  return { ...(await importOriginal<typeof import("@/db")>()), getDb: () => testDb };
});

let requestCookie = "";
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "localhost:3000", "x-forwarded-proto": "http", cookie: requestCookie }),
  cookies: async () => ({ set: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
// A write drops the browser's cached tabs (src/perf/tabCache.ts); only a server action can.
vi.mock("next/cache", () => ({ updateTag: () => {} }));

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

type Person = { userId: string; name: string };

/** A fake Google user with a live session. */
async function person(name: string): Promise<Person> {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test` })
    .returning();
  return { userId: user.id, name };
}

/** Every request from here on is signed in as `who` (a fresh database session each time). */
async function signInAs(who: Person) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: who.userId, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

type Outcome = { redirect: string } | { status: number } | { value: unknown };

/** What a request to a server action or read ends in: a redirect, an HTTP error page, or a value. */
async function outcome(run: Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await run };
  } catch (error) {
    if (isRedirectError(error)) return { redirect: getURLFromRedirectError(error) };
    if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
    throw error;
  }
}

/** Signs in as `owner`, creates their family through the form, and returns it with its link. */
async function familyOf(owner: Person, name = "Whitfield") {
  await signInAs(owner);
  expect(await outcome(createFamily({}, form({ name })))).toEqual({ redirect: "/" });
  const family = (await getMyFamily())!;
  const { token } = await getInviteSettings(family.id);
  return { family, token: token! };
}

async function membershipsOf(who: Person) {
  return db
    .select({ id: members.id, familyId: members.familyId })
    .from(members)
    .where(eq(members.userId, who.userId));
}

async function listsOf(who: Person) {
  return db
    .select({ id: lists.id })
    .from(lists)
    .innerJoin(members, eq(members.id, lists.memberId))
    .where(eq(members.userId, who.userId));
}

/** The family home's names as the signed-in member sees it: their own first, then everyone else. */
async function homeNames(familyId: FamilyId) {
  const { me, others } = (await getHome(familyId)).home;
  return [me, ...others].map((m) => m.displayName);
}

describe("family membership and invites", () => {
  it("createFamily creates family, owner member, and list", async () => {
    const ann = await person("Ann Whitfield");
    await signInAs(ann);
    expect(await getMyFamily()).toBeNull();

    expect(await outcome(createFamily({}, form({ name: "  Whitfield  " })))).toEqual({
      redirect: "/",
    });

    const family = await getMyFamily();
    expect(family).toMatchObject({ name: "Whitfield" });
    const { home } = await getHome(family!.id);
    expect(home.me).toMatchObject({ displayName: "Ann Whitfield", kind: "adult" });
    expect(home.others).toEqual([]);
    expect(await listsOf(ann)).toHaveLength(1);
    expect((await getInviteSettings(family!.id)).token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("createFamily submitted twice keeps one family", async () => {
    const ann = await person("Ann");
    await signInAs(ann);
    await Promise.all([
      outcome(createFamily({}, form({ name: "Whitfield" }))),
      outcome(createFamily({}, form({ name: "Whitfield" }))),
    ]);
    await outcome(createFamily({}, form({ name: "Second try" })));
    expect(await membershipsOf(ann)).toHaveLength(1);
    expect(await listsOf(ann)).toHaveLength(1);
    expect(await getMyFamily()).toMatchObject({ name: "Whitfield" });
  });

  it("createFamily rejects a blank or too-long name and creates nothing", async () => {
    const ann = await person("Ann");
    await signInAs(ann);
    expect(await outcome(createFamily({}, form({ name: "   " })))).toEqual({
      value: { error: "Give your family a name.", name: "   " },
    });
    expect(await outcome(createFamily({}, form({ name: "x".repeat(81) })))).toMatchObject({
      value: { error: "Use 80 characters or fewer." },
    });
    expect(await outcome(createFamily({}, new FormData()))).toMatchObject({
      value: { error: "Give your family a name." },
    });
    expect(await getMyFamily()).toBeNull();
  });

  it("joinFamily with valid token adds member and list", async () => {
    const ann = await person("Ann");
    const { family, token } = await familyOf(ann);

    const ben = await person("Ben");
    await signInAs(ben);
    expect(await getJoinDecision(token)).toEqual({ status: "open", family });
    expect(await outcome(joinFamily(form({ token })))).toEqual({ redirect: "/" });

    expect(await getMyFamily()).toEqual(family);
    expect(await homeNames(family.id)).toEqual(["Ben", "Ann"]);
    expect(await listsOf(ben)).toHaveLength(1);
    expect(await getJoinDecision(token)).toEqual({ status: "member", family });
  });

  it("joinFamily is idempotent for an existing member", async () => {
    const ann = await person("Ann");
    const { family, token } = await familyOf(ann);
    // The owner opening their own link changes nothing.
    expect(await outcome(joinFamily(form({ token })))).toEqual({ redirect: "/" });

    const ben = await person("Ben");
    await signInAs(ben);
    const results = await Promise.all([
      outcome(joinFamily(form({ token }))),
      outcome(joinFamily(form({ token }))),
    ]);
    expect(results).toEqual([{ redirect: "/" }, { redirect: "/" }]);
    expect(await outcome(joinFamily(form({ token })))).toEqual({ redirect: "/" });

    expect(await membershipsOf(ann)).toHaveLength(1);
    expect(await membershipsOf(ben)).toHaveLength(1);
    expect(await listsOf(ben)).toHaveLength(1);
    expect(await homeNames(family.id)).toEqual(["Ben", "Ann"]);
  });

  it("joinFamily rejects a revoked token", async () => {
    const ann = await person("Ann");
    const { family, token: oldToken } = await familyOf(ann);
    expect(await outcome(resetInvite(form({ familyId: family.id })))).toEqual({
      redirect: "/settings",
    });

    const ben = await person("Ben");
    await signInAs(ben);
    // Nothing about the family: just "invalid".
    expect(await getJoinDecision(oldToken)).toEqual({ status: "invalid" });
    expect(await outcome(joinFamily(form({ token: oldToken })))).toEqual({
      redirect: `/join/${oldToken}`,
    });
    expect(await membershipsOf(ben)).toEqual([]);
    expect(await getMyFamily()).toBeNull();
  });

  it("joinFamily rejects unknown and malformed tokens", async () => {
    const ann = await person("Ann");
    await familyOf(ann);
    const ben = await person("Ben");
    await signInAs(ben);
    const unknown = "A".repeat(43);
    for (const token of [unknown, "abc123", "", "x".repeat(44)]) {
      expect(await getJoinDecision(token)).toEqual({ status: "invalid" });
      await outcome(joinFamily(form({ token })));
    }
    expect(await membershipsOf(ben)).toEqual([]);
  });

  it("joinFamily keeps a user in one family", async () => {
    const ann = await person("Ann");
    const { family: whitfield, token } = await familyOf(ann);
    const cal = await person("Cal");
    const { family: castillo } = await familyOf(cal, "Castillo");

    expect(await getJoinDecision(token)).toEqual({
      status: "in-other-family",
      family: whitfield,
      ownFamily: castillo,
    });
    expect(await outcome(joinFamily(form({ token })))).toEqual({ redirect: `/join/${token}` });
    expect(await membershipsOf(cal)).toEqual([{ id: expect.any(String), familyId: castillo.id }]);
    await signInAs(ann);
    expect(await homeNames(whitfield.id)).toEqual(["Ann"]);
  });

  it("resetInvite revokes old token", async () => {
    const ann = await person("Ann");
    const { family, token: oldToken } = await familyOf(ann);

    await outcome(resetInvite(form({ familyId: family.id })));
    const { token: newToken } = await getInviteSettings(family.id);
    expect(newToken).not.toBeNull();
    expect(newToken).not.toBe(oldToken);

    // Exactly one working link, and it is the new one.
    const active = await db.select().from(invites).where(eq(invites.familyId, family.id));
    expect(active.filter((i) => i.revokedAt === null).map((i) => i.token)).toEqual([newToken]);

    const ben = await person("Ben");
    await signInAs(ben);
    expect(await getJoinDecision(oldToken)).toEqual({ status: "invalid" });
    expect(await getJoinDecision(newToken!)).toEqual({ status: "open", family });
  });

  it("non-member cannot read family data", async () => {
    const ann = await person("Ann");
    const { family, token } = await familyOf(ann);

    const mallory = await person("Mallory");
    await signInAs(mallory);
    expect(await outcome(getHome(family.id))).toEqual({ status: 404 });
    expect(await outcome(getInviteSettings(family.id))).toEqual({ status: 404 });
    expect(await outcome(resetInvite(form({ familyId: family.id })))).toEqual({ status: 404 });
    expect(await outcome(resetInvite(form({ familyId: "not-a-uuid" })))).toEqual({ status: 404 });

    // A member of another family is no closer.
    await familyOf(mallory, "Mallory's");
    expect(await outcome(getHome(family.id))).toEqual({ status: 404 });
    expect(await outcome(getInviteSettings(family.id))).toEqual({ status: 404 });

    // Signed out, the same.
    requestCookie = "";
    expect(await outcome(getHome(family.id))).toEqual({ status: 404 });
    expect(await outcome(getInviteSettings(family.id))).toEqual({ status: 404 });
    expect(await getJoinDecision(token)).toBeNull();
    expect(await getMyFamily()).toBeNull();

    // The link Mallory tried to reset still works.
    await signInAs(ann);
    expect((await getInviteSettings(family.id)).token).toBe(token as InviteToken);
  });
});
