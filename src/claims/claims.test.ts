import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdultMember } from "@/auth/current";
import { getDb } from "@/db";
import type { ItemId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { claimContributors, claims, members, sessions } from "@/db/schema";
import {
  addAdult,
  addItem,
  addKid,
  claim,
  contribute,
  createFamily,
  type TestMember,
} from "@/db/test-fixtures";
import * as actions from "./actions";
import { claimItem, unclaimItem } from "./store";

// Claiming and unclaiming on a fresh PGlite database (fake people only): the rules in ./store.ts,
// and the server actions driven the way a request does, with only the session cookie faked.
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
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  refresh,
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
  refresh.mockClear();
});

const adult = (m: TestMember): AdultMember => ({ id: m.id, familyId: m.familyId, kind: "adult" });

/** The Whitfields: Ann, Ben and Cal, and Maya, a kid Ann manages. */
async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  const ben = await addAdult(db, familyId, "Ben Okafor");
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  const maya = await addKid(db, familyId, [ann.id], "Maya");
  return { familyId, ann, ben, cal, maya };
}

async function claimsOn(itemId: ItemId) {
  return db.select().from(claims).where(eq(claims.itemId, itemId));
}

async function claimOn(itemId: ItemId) {
  const [row] = await claimsOn(itemId);
  return row;
}

/** Who chipped in on `itemId`'s claim, earliest first. */
async function contributorsOn(itemId: ItemId) {
  const rows = await db
    .select({ memberId: claimContributors.memberId })
    .from(claimContributors)
    .innerJoin(claims, eq(claims.id, claimContributors.claimId))
    .where(eq(claims.itemId, itemId))
    .orderBy(claimContributors.createdAt);
  return rows.map((r) => r.memberId);
}

/** Every request from here on is signed in as the adult `who`. */
async function signInAs(who: TestMember) {
  const [row] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.id, who.id));
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: row.userId!, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

describe("claimItem and unclaimItem", () => {
  it("claims an open wish on someone else's list", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);

    expect(await claimItem(db, adult(ben), item)).toEqual({ ok: true });
    expect(await claimsOn(item)).toEqual([
      expect.objectContaining({ claimerMemberId: ben.id, ownerMemberId: ann.id }),
    ]);
  });

  it("cannot claim own item", async () => {
    const { ann } = await whitfields();
    const item = await addItem(db, ann);

    expect(await claimItem(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
    expect(await claimsOn(item)).toEqual([]);
  });

  it("tells the owner nothing about a claim on their own wish", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);
    await claimItem(db, adult(ben), item);

    // "own_item" either way: never "already_claimed" or "not_claimer", which would give it away.
    expect(await claimItem(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
    expect(await unclaimItem(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
    expect(await claimsOn(item)).toHaveLength(1);
  });

  it("a manager may claim their kid's wish", async () => {
    const { ann, maya } = await whitfields();
    const item = await addItem(db, maya);

    expect(await claimItem(db, adult(ann), item)).toEqual({ ok: true });
  });

  it("a second claim on the same wish is already_claimed", async () => {
    const { ann, ben, cal } = await whitfields();
    const item = await addItem(db, ann);
    await claimItem(db, adult(ben), item);

    expect(await claimItem(db, adult(cal), item)).toEqual({ ok: false, reason: "already_claimed" });
    expect(await claimItem(db, adult(ben), item)).toEqual({ ok: false, reason: "already_claimed" });
    expect(await claimsOn(item)).toEqual([expect.objectContaining({ claimerMemberId: ben.id })]);
  });

  it("only claimer can unclaim", async () => {
    const { ann, ben, cal, maya } = await whitfields();
    const item = await addItem(db, maya);
    await claimItem(db, adult(ben), item);

    expect(await unclaimItem(db, adult(cal), item)).toEqual({ ok: false, reason: "not_claimer" });
    // Managing the kid doesn't make Ann the claimer.
    expect(await unclaimItem(db, adult(ann), item)).toEqual({ ok: false, reason: "not_claimer" });
    expect(await claimsOn(item)).toHaveLength(1);

    expect(await unclaimItem(db, adult(ben), item)).toEqual({ ok: true });
    expect(await claimsOn(item)).toEqual([]);
    expect(await unclaimItem(db, adult(ben), item)).toEqual({ ok: false, reason: "not_claimer" });
  });

  it("a wish in another family, or no wish at all, is not_found", async () => {
    const { ann } = await whitfields();
    const item = await addItem(db, ann);
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Ozzie Outsider");

    expect(await claimItem(db, adult(outsider), item)).toEqual({ ok: false, reason: "not_found" });
    expect(await unclaimItem(db, adult(outsider), item)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await claimItem(db, adult(ann), randomUUID() as ItemId)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await claimsOn(item)).toEqual([]);
  });

  it("concurrent claims: exactly one succeeds", async () => {
    const { familyId, ann } = await whitfields();
    const item = await addItem(db, ann);
    const claimers = await Promise.all(
      Array.from({ length: 10 }, (_, i) => addAdult(db, familyId, `Cousin ${i}`)),
    );

    const results = await Promise.all(claimers.map((c) => claimItem(db, adult(c), item)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "already_claimed")).toHaveLength(9);
    expect(await claimsOn(item)).toHaveLength(1);
  });
});

describe("claim server actions", () => {
  it("claim and unclaim as the signed-in member, refreshing the page", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);
    await signInAs(ben);

    expect(await actions.claimItem(item)).toEqual({ ok: true });
    expect(await claimsOn(item)).toEqual([expect.objectContaining({ claimerMemberId: ben.id })]);
    expect(await actions.unclaimItem(item)).toEqual({ ok: true });
    expect(await claimsOn(item)).toEqual([]);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("bought, chip-in and leave as the signed-in member, refreshing the page", async () => {
    const { ann, ben, cal } = await whitfields();
    const item = await addItem(db, ann);
    await claimItem(db, adult(ben), item);
    await signInAs(ben);

    expect(await actions.setBought(item, true)).toEqual({ ok: true });
    expect(await actions.setChipIn(item, true)).toEqual({ ok: true });
    await signInAs(cal);
    expect(await actions.chipIn(item)).toEqual({ ok: true });
    expect(await contributorsOn(item)).toEqual([cal.id]);
    expect(await actions.leaveChipIn(item)).toEqual({ ok: true });
    expect(await contributorsOn(item)).toEqual([]);
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(await claimOn(item)).toEqual(
      expect.objectContaining({ boughtAt: expect.any(Date), chipInOpen: true }),
    );
  });

  it("malformed switches are refused and change nothing", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);
    await claimItem(db, adult(ben), item);
    await signInAs(ben);

    expect(await actions.setBought(item, "yes")).toEqual({ ok: false, reason: "not_found" });
    expect(await actions.setChipIn(item, 1)).toEqual({ ok: false, reason: "not_found" });
    expect(await actions.unclaimItem(item, "true")).toEqual({ ok: false, reason: "not_found" });
    expect(await claimOn(item)).toEqual(
      expect.objectContaining({ boughtAt: null, chipInOpen: false }),
    );
  });

  it("the owner's responses carry nothing about a bought group gift on their wish", async () => {
    const { ann, ben, cal } = await whitfields();
    const item = await addItem(db, ann);
    const [row] = await claim(db, item, ann, ben.id);
    await db
      .update(claims)
      .set({ boughtAt: new Date(), chipInOpen: true })
      .where(eq(claims.id, row.id));
    await contribute(db, row, cal.id);
    await signInAs(ann);

    const responses = [
      await actions.unclaimItem(item),
      await actions.unclaimItem(item, true),
      await actions.setBought(item, false),
      await actions.setChipIn(item, false),
      await actions.chipIn(item),
      await actions.leaveChipIn(item),
    ];

    expect(responses).toEqual(Array(6).fill({ ok: false, reason: "own_item" }));
    const json = JSON.stringify(responses);
    for (const leak of ["Ben", "Cal", ben.id, cal.id, row.id]) expect(json).not.toContain(leak);
    expect(refresh).not.toHaveBeenCalled();
    expect(await claimOn(item)).toEqual(
      expect.objectContaining({ boughtAt: expect.any(Date), chipInOpen: true }),
    );
    expect(await contributorsOn(item)).toEqual([cal.id]);
  });

  it("the owner's response carries no claim info for their own wish", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);
    const [row] = await claim(db, item, ann, ben.id);
    await signInAs(ann);

    const responses = [await actions.claimItem(item), await actions.unclaimItem(item)];

    expect(responses).toEqual([
      { ok: false, reason: "own_item" },
      { ok: false, reason: "own_item" },
    ]);
    const json = JSON.stringify(responses);
    expect(json).not.toContain("Ben");
    expect(json).not.toContain(ben.id);
    expect(json).not.toContain(row.id);
    // Nothing changed, so the owner's page isn't re-rendered into the response either.
    expect(refresh).not.toHaveBeenCalled();
  });

  it("signed out, or a malformed item id, is not_found and changes nothing", async () => {
    const { ann } = await whitfields();
    const item = await addItem(db, ann);

    expect(await actions.claimItem(item)).toEqual({ ok: false, reason: "not_found" });
    const { ben } = await whitfields();
    await signInAs(ben);
    expect(await actions.claimItem("not-an-item")).toEqual({ ok: false, reason: "not_found" });
    expect(await claimsOn(item)).toEqual([]);
  });
});
