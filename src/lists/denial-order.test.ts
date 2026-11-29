import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { members, sessions, users } from "@/db/schema";
import { addAdult, addKid, createFamily, type TestMember } from "@/db/test-fixtures";
import { kidListPage } from "@/items/editor";
import { memberPage } from "./queries";

// The proxy's decisions for a member page and a kid's editor (#75 review): someone with no family,
// or removed from it, is turned away by their own membership. Whatever the member or list they ask
// for, its lookup can't decide that answer, slow it down, or turn it into an error. So every read
// in the family and item stores, other than the viewer's own membership, fails here while `broken`.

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

const { broken, breakTargetReads } = vi.hoisted(() => {
  /** The viewer's own membership reads. Everything else in the stores names a target. */
  const membershipReads = new Set(["membershipOfUser", "membershipOfUserWith"]);
  const broken = { on: false };
  function breakTargetReads<T extends Record<string, unknown>>(store: T): T {
    return Object.fromEntries(
      Object.entries(store).map(([name, value]) =>
        typeof value === "function" && !membershipReads.has(name)
          ? [
              name,
              (...args: unknown[]) => {
                if (broken.on) throw new Error(`target lookup unavailable: ${name}`);
                return (value as (...a: unknown[]) => unknown)(...args);
              },
            ]
          : [name, value],
      ),
    ) as T;
  }
  return { broken, breakTargetReads };
});
vi.mock("@/family/store", async (importOriginal) =>
  breakTargetReads(await importOriginal<typeof import("@/family/store")>()),
);
vi.mock("@/items/store", async (importOriginal) =>
  breakTargetReads(await importOriginal<typeof import("@/items/store")>()),
);

vi.stubEnv("AUTH_SECRET", "unit-test-only-not-a-secret");

let db: PgliteDb;
let adult: TestMember;
let kid: TestMember;
beforeAll(async () => {
  db = (await getDb()) as PgliteDb;
  const familyId = await createFamily(db, "Marigold");
  adult = await addAdult(db, familyId, "Opal Marigold");
  kid = await addKid(db, familyId, [adult.id], "Fern Marigold");
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(() => {
  broken.on = false;
  requestCookie = "";
});

/** Every request from here on is signed in as `userId`. */
async function signInAs(userId: string) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

async function userWithoutFamily() {
  const [user] = await db
    .insert(users)
    .values({ name: "Nobody", email: `${randomUUID()}@example.test` })
    .returning();
  return user.id;
}

/** An adult who was in the family and has since been removed: their member row is gone. */
async function removedAdult() {
  const familyId = await createFamily(db, "Left");
  const former = await addAdult(db, familyId, "Former Member");
  const [{ userId }] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.id, former.id));
  await db.delete(members).where(eq(members.id, former.id));
  return userId!;
}

const TARGETS = () => [adult.id, kid.id, randomUUID() as MemberId];

describe("a viewer with no membership", () => {
  for (const [who, userId] of [
    ["never joined", userWithoutFamily],
    ["removed", removedAdult],
  ] as const) {
    it(`gets a 404 for any member page (${who}), whatever the member lookup does`, async () => {
      await signInAs(await userId());
      broken.on = true;
      for (const target of TARGETS()) {
        await expect(memberPage(target)).resolves.toEqual({ to: "not-found" });
      }
    });

    it(`gets a 404 for any kid's editor (${who}), whatever the list lookup does`, async () => {
      await signInAs(await userId());
      broken.on = true;
      for (const target of TARGETS()) {
        await expect(kidListPage(target)).resolves.toEqual({ to: "not-found" });
      }
    });
  }
});

describe("a member", () => {
  it("still gets their family's lists, their own redirect, and a 404 for other families", async () => {
    const [{ userId }] = await db
      .select({ userId: members.userId })
      .from(members)
      .where(eq(members.id, adult.id));
    await signInAs(userId!);
    const stranger = await addAdult(db, await createFamily(db, "Other"), "Stranger");

    expect(await memberPage(kid.id)).toMatchObject({ to: "list", memberId: kid.id });
    expect(await memberPage(adult.id)).toEqual({ to: "my-list" });
    expect(await memberPage(stranger.id)).toEqual({ to: "not-found" });
    expect(await memberPage(randomUUID())).toEqual({ to: "not-found" });

    expect(await kidListPage(kid.id)).toEqual({ to: "kid" });
    expect(await kidListPage(adult.id)).toEqual({ to: "own" });
    expect(await kidListPage(stranger.id)).toEqual({ to: "not-found" });
  });
});
