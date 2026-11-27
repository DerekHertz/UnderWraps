import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import type { ItemId } from "@/db/ids";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { claimContributors, claims, members } from "@/db/schema";
import {
  addAdult,
  addItem,
  addKid,
  contribute,
  createFamily,
  PG,
  pgError,
  type TestMember,
} from "@/db/test-fixtures";
import { chipIn, claimItem, leaveChipIn, setBought, setChipIn, unclaimItem } from "./store";

// Marking gifts bought and group gifts (#52) on a fresh PGlite database (fake people only): who may
// do what, and what the database itself refuses. Races are in claims.postgres.test.ts.

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

const adult = (m: TestMember): AdultMember => ({ id: m.id, familyId: m.familyId, kind: "adult" });

/** The Whitfields: Ann, Ben, Cal and Dee, and Maya, a kid Ann manages. */
async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  const ben = await addAdult(db, familyId, "Ben Okafor");
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  const dee = await addAdult(db, familyId, "Dee Whitfield");
  const maya = await addKid(db, familyId, [ann.id], "Maya");
  return { familyId, ann, ben, cal, dee, maya };
}

async function claimOn(itemId: ItemId) {
  const [row] = await db.select().from(claims).where(eq(claims.itemId, itemId));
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

describe("bought", () => {
  it("only the organizer marks it bought or not", async () => {
    const { ann, ben, cal, maya } = await whitfields();
    const item = await addItem(db, maya);
    await claimItem(db, adult(ben), item);

    expect(await setBought(db, adult(cal), item, true)).toEqual({
      ok: false,
      reason: "not_claimer",
    });
    // Managing Maya doesn't make Ann the organizer.
    expect(await setBought(db, adult(ann), item, true)).toEqual({
      ok: false,
      reason: "not_claimer",
    });
    expect((await claimOn(item)).boughtAt).toBeNull();

    expect(await setBought(db, adult(ben), item, true)).toEqual({ ok: true });
    const first = (await claimOn(item)).boughtAt;
    expect(first).toBeInstanceOf(Date);
    // Marking it again keeps when it was bought.
    expect(await setBought(db, adult(ben), item, true)).toEqual({ ok: true });
    expect((await claimOn(item)).boughtAt).toEqual(first);
    expect(await setBought(db, adult(ben), item, false)).toEqual({ ok: true });
    expect((await claimOn(item)).boughtAt).toBeNull();
  });

  it("the owner, an outsider and an unclaimed wish get a refusal and change nothing", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);
    const unclaimed = await addItem(db, ann);
    await claimItem(db, adult(ben), item);
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Ozzie Outsider");

    expect(await setBought(db, adult(ann), item, true)).toEqual({ ok: false, reason: "own_item" });
    expect(await setBought(db, adult(outsider), item, true)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await setBought(db, adult(ben), unclaimed, true)).toEqual({
      ok: false,
      reason: "not_claimer",
    });
    expect((await claimOn(item)).boughtAt).toBeNull();
  });

  it("unclaiming a bought gift asks first", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ann);
    await claimItem(db, adult(ben), item);
    await setBought(db, adult(ben), item, true);

    expect(await unclaimItem(db, adult(ben), item)).toEqual({
      ok: false,
      reason: "confirm",
      bought: true,
      contributors: 0,
    });
    expect(await claimOn(item)).toBeDefined();
    expect(await unclaimItem(db, adult(ben), item, { confirmed: true })).toEqual({ ok: true });
    expect(await claimOn(item)).toBeUndefined();
  });
});

describe("group gifts", () => {
  /** Ben claims one of Ann's wishes and opens it to chip-in. */
  async function openGroup() {
    const family = await whitfields();
    const item = await addItem(db, family.ann);
    await claimItem(db, adult(family.ben), item);
    expect(await setChipIn(db, adult(family.ben), item, true)).toEqual({ ok: true });
    return { ...family, item };
  }

  it("only the organizer opens and closes chip-in", async () => {
    const { ann, ben, cal, item } = await openGroup();

    expect(await setChipIn(db, adult(cal), item, false)).toEqual({
      ok: false,
      reason: "not_claimer",
    });
    expect(await setChipIn(db, adult(ann), item, false)).toEqual({
      ok: false,
      reason: "own_item",
    });
    expect((await claimOn(item)).chipInOpen).toBe(true);
    expect(await setChipIn(db, adult(ben), item, false)).toEqual({ ok: true });
    expect((await claimOn(item)).chipInOpen).toBe(false);
  });

  it("family members chip in once, however often they ask; the claim stays the organizer's", async () => {
    const { ben, cal, dee, item } = await openGroup();

    expect(await chipIn(db, adult(cal), item)).toEqual({ ok: true });
    expect(await chipIn(db, adult(cal), item)).toEqual({ ok: true });
    expect(await chipIn(db, adult(dee), item)).toEqual({ ok: true });

    expect(await contributorsOn(item)).toEqual([cal.id, dee.id]);
    expect(await claimOn(item)).toEqual(expect.objectContaining({ claimerMemberId: ben.id }));
  });

  it("the owner can't chip in, and the answer says nothing about the group", async () => {
    const { ann, item } = await openGroup();

    expect(await chipIn(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
    expect(await leaveChipIn(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
    expect(await contributorsOn(item)).toEqual([]);
    // Nor will the database take it.
    expect(await pgError(contribute(db, await claimOn(item), ann.id))).toEqual({
      code: PG.checkViolation,
      constraint: "claim_contributors_not_owner",
    });
  });

  it("the owner gets the same answer whether or not the wish is a group gift", async () => {
    const { ann, ben } = await whitfields();
    const plain = await addItem(db, ann);
    const unclaimed = await addItem(db, ann);
    const group = await addItem(db, ann);
    await claimItem(db, adult(ben), plain);
    await claimItem(db, adult(ben), group);
    await setChipIn(db, adult(ben), group, true);

    for (const item of [plain, unclaimed, group]) {
      expect(await chipIn(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
      expect(await leaveChipIn(db, adult(ann), item)).toEqual({ ok: false, reason: "own_item" });
      expect(await setBought(db, adult(ann), item, true)).toEqual({
        ok: false,
        reason: "own_item",
      });
      expect(await unclaimItem(db, adult(ann), item, { confirmed: true })).toEqual({
        ok: false,
        reason: "own_item",
      });
    }
  });

  it("the organizer can't chip in on or leave their own group", async () => {
    const { ben, item } = await openGroup();

    expect(await chipIn(db, adult(ben), item)).toEqual({ ok: false, reason: "organizer" });
    expect(await leaveChipIn(db, adult(ben), item)).toEqual({ ok: false, reason: "organizer" });
    expect(await pgError(contribute(db, await claimOn(item), ben.id))).toEqual({
      code: PG.checkViolation,
      constraint: "claim_contributors_not_organizer",
    });
    expect(await claimOn(item)).toBeDefined();
  });

  it("someone outside the family is not_found, and can't be added by hand", async () => {
    const { item } = await openGroup();
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Ozzie Outsider");

    expect(await chipIn(db, adult(outsider), item)).toEqual({ ok: false, reason: "not_found" });
    expect(await leaveChipIn(db, adult(outsider), item)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await pgError(contribute(db, await claimOn(item), outsider.id))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "claim_contributors_member_fk",
    });
  });

  it("a closed or unclaimed wish takes no chip-ins; closing keeps whoever is in", async () => {
    const { ann, ben, cal, dee, item } = await openGroup();
    const unclaimed = await addItem(db, ann);
    await chipIn(db, adult(cal), item);

    await setChipIn(db, adult(ben), item, false);

    expect(await chipIn(db, adult(dee), item)).toEqual({ ok: false, reason: "not_open" });
    expect(await chipIn(db, adult(dee), unclaimed)).toEqual({ ok: false, reason: "not_open" });
    expect(await contributorsOn(item)).toEqual([cal.id]);
    // A contributor may still leave a closed group.
    expect(await leaveChipIn(db, adult(cal), item)).toEqual({ ok: true });
    expect(await contributorsOn(item)).toEqual([]);
  });

  it("a manager may chip in on their kid's wish, as they may claim it (#9)", async () => {
    const { ann, ben, maya } = await whitfields();
    const item = await addItem(db, maya);
    await claimItem(db, adult(ben), item);
    await setChipIn(db, adult(ben), item, true);

    expect(await chipIn(db, adult(ann), item)).toEqual({ ok: true });
    expect(await contributorsOn(item)).toEqual([ann.id]);
  });

  it("leaving removes only your own row", async () => {
    const { cal, dee, item } = await openGroup();
    await chipIn(db, adult(cal), item);
    await chipIn(db, adult(dee), item);

    expect(await leaveChipIn(db, adult(cal), item)).toEqual({ ok: true });
    expect(await leaveChipIn(db, adult(cal), item)).toEqual({ ok: false, reason: "not_in" });
    expect(await contributorsOn(item)).toEqual([dee.id]);
  });

  it("only the organizer unclaims; with others in it asks first, then they go too", async () => {
    const { ben, cal, dee, item } = await openGroup();
    await chipIn(db, adult(cal), item);
    await chipIn(db, adult(dee), item);

    expect(await unclaimItem(db, adult(cal), item, { confirmed: true })).toEqual({
      ok: false,
      reason: "not_claimer",
    });
    expect(await unclaimItem(db, adult(ben), item)).toEqual({
      ok: false,
      reason: "confirm",
      bought: false,
      contributors: 2,
    });
    expect(await contributorsOn(item)).toHaveLength(2);

    expect(await unclaimItem(db, adult(ben), item, { confirmed: true })).toEqual({ ok: true });
    expect(await claimOn(item)).toBeUndefined();
    const left = await db
      .select()
      .from(claimContributors)
      .where(eq(claimContributors.claimerMemberId, ben.id));
    expect(left).toEqual([]);
  });

  it("an open group nobody joined unclaims without asking", async () => {
    const { ben, item } = await openGroup();

    expect(await unclaimItem(db, adult(ben), item)).toEqual({ ok: true });
  });

  it("a contributor's row goes when they leave or are removed from the family", async () => {
    const { cal, dee, item } = await openGroup();
    await chipIn(db, adult(cal), item);
    await chipIn(db, adult(dee), item);

    // What leaving or being removed does (#50): the member row goes and the database cascades.
    await db.delete(members).where(eq(members.id, cal.id));

    expect(await contributorsOn(item)).toEqual([dee.id]);
  });

  it("the organizer leaving the family takes the claim and its contributors", async () => {
    const { ben, cal, item } = await openGroup();
    await chipIn(db, adult(cal), item);

    await db.delete(members).where(eq(members.id, ben.id));

    expect(await claimOn(item)).toBeUndefined();
    expect(await contributorsOn(item)).toEqual([]);
    expect(
      await db.select().from(claimContributors).where(eq(claimContributors.memberId, cal.id)),
    ).toEqual([]);
  });
});
