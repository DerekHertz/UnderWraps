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
import type { MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { members, sessions, users } from "@/db/schema";
import { createFamily, joinFamily } from "@/family/actions";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { addKidAction } from "@/kids/actions";
import { getKidsIManage } from "@/kids/queries";
import { renameSelfAction } from "./actions";
import { getAccount } from "./queries";

// Drives the account action and query the way a request does: only the session cookie is faked
// (as in src/kids/kids.test.ts), and every query goes to a fresh PGlite database.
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

async function signInAs(userId: string) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

type Outcome = { redirect: string } | { status: number } | { value: unknown };

async function outcome(run: Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await run };
  } catch (error) {
    if (isRedirectError(error)) return { redirect: getURLFromRedirectError(error) };
    if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
    throw error;
  }
}

/** A new signed-in user (left signed in) with a Google-style name and a unique email. */
async function newUser(name: string) {
  const email = `${randomUUID()}@example.test`;
  const [user] = await db.insert(users).values({ name, email }).returning();
  await signInAs(user.id);
  return { userId: user.id, email };
}

async function memberIdOf(userId: string): Promise<MemberId> {
  const [member] = await db
    .select({ id: members.id })
    .from(members)
    .where(eq(members.userId, userId));
  return member.id;
}

async function nameOf(id: MemberId) {
  const [row] = await db
    .select({ displayName: members.displayName })
    .from(members)
    .where(eq(members.id, id));
  return row.displayName;
}

/** Ann founds a family, Ben joins it, and Ann adds a kid; Ben is left signed in. */
async function family() {
  const ann = await newUser("Ann");
  await createFamily({}, form({ name: "Whitfield" })).catch(() => {});
  const { token } = await getInviteSettings((await getMyFamily())!.id);
  expect(await addKidAction({ status: "idle" }, form({ name: "Maya" }))).toEqual({
    status: "saved",
  });
  const [maya] = await getKidsIManage();
  const ben = await newUser("Ben");
  await joinFamily(form({ token: token! })).catch(() => {});
  return {
    ann: { ...ann, memberId: await memberIdOf(ann.userId) },
    ben: { ...ben, memberId: await memberIdOf(ben.userId) },
    mayaId: maya.id,
  };
}

const IDLE = { status: "idle" } as const;

describe("renaming yourself", () => {
  it("changes only the caller's own member row", async () => {
    const { ann, ben, mayaId } = await family();

    // Anyone else's id, or no member at all: a 404, and nobody is renamed.
    const others = [ann.memberId, mayaId, randomUUID(), "not-a-uuid", ""];
    for (const memberId of others) {
      expect(
        await outcome(renameSelfAction(IDLE, form({ memberId, name: "Hijacked" }))),
        memberId,
      ).toEqual({ status: 404 });
    }
    expect(await nameOf(ann.memberId)).toBe("Ann");
    expect(await nameOf(mayaId)).toBe("Maya");
    expect(await nameOf(ben.memberId)).toBe("Ben");

    // Your own id, in any case: your row and no other.
    const own = form({ memberId: ben.memberId.toUpperCase(), name: "  Benjamin O.  " });
    expect(await renameSelfAction(IDLE, own)).toEqual({ status: "saved" });
    expect(await nameOf(ben.memberId)).toBe("Benjamin O.");
    expect(await nameOf(ann.memberId)).toBe("Ann");
    expect(await nameOf(mayaId)).toBe("Maya");
  });

  it("keeps a form shown for one account from renaming the next one signed in", async () => {
    const { ann, ben } = await family();
    // Ben's account page was open; Ann signs in on the same browser and the old form is sent.
    await signInAs(ann.userId);
    const stale = form({ memberId: ben.memberId, name: "Ben's name for himself" });
    expect(await outcome(renameSelfAction(IDLE, stale))).toEqual({ status: 404 });
    expect(await nameOf(ann.memberId)).toBe("Ann");
    expect(await nameOf(ben.memberId)).toBe("Ben");
  });

  it("validates the name like every other name: 1 to 80 characters, trimmed", async () => {
    const { ben } = await family();
    for (const name of ["", "   ", "x".repeat(81)]) {
      expect(await renameSelfAction(IDLE, form({ memberId: ben.memberId, name }))).toMatchObject({
        status: "invalid",
        name,
      });
    }
    // 80 is allowed, so the message says so.
    expect(
      await renameSelfAction(IDLE, form({ memberId: ben.memberId, name: "x".repeat(81) })),
    ).toMatchObject({ error: "Use 80 characters or fewer." });
    expect(
      await renameSelfAction(IDLE, form({ memberId: ben.memberId, name: ` ${"x".repeat(80)} ` })),
    ).toEqual({ status: "saved" });
    expect(await nameOf(ben.memberId)).toBe("x".repeat(80));

    // No name field at all says why too.
    expect(await renameSelfAction(IDLE, form({ memberId: ben.memberId }))).toEqual({
      status: "invalid",
      error: "Add your name.",
      name: "",
    });
    expect(await nameOf(ben.memberId)).toBe("x".repeat(80));
  });

  it("signed out renames nobody", async () => {
    const { ben } = await family();
    requestCookie = "";
    expect(
      await outcome(renameSelfAction(IDLE, form({ memberId: ben.memberId, name: "Nobody" }))),
    ).toEqual({ redirect: "/sign-in?callbackUrl=%2Faccount" });
    expect(await nameOf(ben.memberId)).toBe("Ben");
  });
});

describe("the account page's data", () => {
  it("is your Google email, your family and your name in it", async () => {
    const { ben } = await family();
    await renameSelfAction(IDLE, form({ memberId: ben.memberId, name: "Benny" }));
    const { id } = (await getMyFamily())!;
    expect(await getAccount()).toEqual({
      email: ben.email,
      family: {
        id,
        name: "Whitfield",
        me: { id: ben.memberId, displayName: "Benny" },
        leave: { lastAdult: false, blockedBy: [] },
      },
    });
  });

  it("has no family before you start or join one", async () => {
    const { email } = await newUser("Cleo");
    expect(await getAccount()).toEqual({ email, family: null });
  });

  it("sends a signed-out visitor to sign in, back to the account page", async () => {
    expect(await outcome(getAccount())).toEqual({ redirect: "/sign-in?callbackUrl=%2Faccount" });
  });
});
