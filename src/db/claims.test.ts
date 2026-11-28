import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { claimedCountsVisibleTo, claimsVisibleTo } from "./claims";
import { createTestDb } from "./pglite";
import { addAdult, addItem, addKid, claim, createFamily, type TestMember } from "./test-fixtures";
import { createTestDatabase } from "./test-postgres";

// The redaction is in SQL, so these run on PGlite always and on a real Postgres server as well when
// TEST_POSTGRES_URL is set (CI sets it; see README).
const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

type Opened = { db: Db; close(): Promise<void> };
const engines: { name: string; open: (() => Promise<Opened>) | null }[] = [
  {
    name: "PGlite",
    open: async () => {
      const db = await createTestDb();
      return { db, close: () => db.$client.close() };
    },
  },
  {
    name: "a Postgres server",
    open: serverUrl
      ? async () => {
          const testDb = await createTestDatabase(serverUrl);
          return { db: testDb.db, close: () => testDb.drop() };
        }
      : null,
  },
];

describe.each(engines)("on $name", ({ open }) => {
  let opened: Opened | undefined;
  let db: Db;
  let owner: TestMember;
  let parent: TestMember;
  let kid: TestMember;
  let aunt: TestMember;
  let outsider: TestMember;

  beforeAll(async () => {
    if (!open) return;
    opened = await open();
    db = opened.db;
    const familyId = await createFamily(db);
    owner = await addAdult(db, familyId, "Owen Owner");
    parent = await addAdult(db, familyId, "Pat Parent");
    aunt = await addAdult(db, familyId, "Avery Aunt");
    kid = await addKid(db, familyId, [parent.id], "Kit Kid");
    const otherFamilyId = await createFamily(db, "Other Family");
    outsider = await addAdult(db, otherFamilyId, "Ozzie Outsider");
    const outsiderCousin = await addAdult(db, otherFamilyId, "Olive Outsider");

    await claim(db, await addItem(db, owner), owner, aunt.id);
    await claim(db, await addItem(db, kid), kid, aunt.id);
    // Claims that Pat's counts must never reveal: on Pat's own list, and in another family.
    await claim(db, await addItem(db, parent), parent, aunt.id);
    await claim(db, await addItem(db, outsider), outsider, outsiderCousin.id);
  });
  afterAll(async () => {
    await opened?.close();
  });

  describe.skipIf(!open)("claimsVisibleTo", () => {
    it("the list owner sees no claims on their own list", async () => {
      expect(await claimsVisibleTo(db, owner.id, owner.id)).toEqual([]);
    });

    it("another family member sees the claim and who made it", async () => {
      expect(await claimsVisibleTo(db, parent.id, owner.id)).toEqual([
        expect.objectContaining({ claimerMemberId: aunt.id, claimerName: "Avery Aunt" }),
      ]);
    });

    it("a manager sees claims on their kid's list", async () => {
      expect(await claimsVisibleTo(db, parent.id, kid.id)).toEqual([
        expect.objectContaining({ claimerMemberId: aunt.id, claimerName: "Avery Aunt" }),
      ]);
    });

    it("a member of another family sees nothing", async () => {
      expect(await claimsVisibleTo(db, outsider.id, owner.id)).toEqual([]);
    });

    it("ids are branded, so a list id can't be passed as the viewer", () => {
      // @ts-expect-error a ListId is not a MemberId
      const viewer: Parameters<typeof claimsVisibleTo>[1] = owner.listId;
      expect(viewer).toBe(owner.listId);
    });
  });

  describe.skipIf(!open)("claimedCountsVisibleTo", () => {
    it("never counts the viewer's own list, though it has a claim", async () => {
      const counts = await claimedCountsVisibleTo(db, parent.id);
      expect(counts.has(parent.id), "count map contains viewer").toBe(false);
    });

    it("never counts a list in another family", async () => {
      const counts = await claimedCountsVisibleTo(db, parent.id);
      expect(counts.has(outsider.id), "count map contains foreign owner").toBe(false);
    });

    it("counts a managed kid's list, and the other adults' lists", async () => {
      const counts = await claimedCountsVisibleTo(db, parent.id);
      expect(counts.get(kid.id)).toBe(1);
      expect(Object.fromEntries(counts)).toEqual({ [owner.id]: 1, [kid.id]: 1 });
    });

    it("an outsider's counts hold nothing from this family", async () => {
      const counts = await claimedCountsVisibleTo(db, outsider.id);
      expect(counts.size, "outsider sees a count").toBe(0);
    });
  });
});
