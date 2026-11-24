import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimsVisibleTo } from "./claims";
import { createTestDb, type PgliteDb } from "./pglite";
import { addAdult, addItem, addKid, claim, createFamily, type TestMember } from "./test-fixtures";

let db: PgliteDb;
let owner: TestMember;
let parent: TestMember;
let kid: TestMember;
let aunt: TestMember;
let outsider: TestMember;

beforeAll(async () => {
  db = await createTestDb();
  const familyId = await createFamily(db);
  owner = await addAdult(db, familyId, "Owen Owner");
  parent = await addAdult(db, familyId, "Pat Parent");
  aunt = await addAdult(db, familyId, "Avery Aunt");
  kid = await addKid(db, familyId, [parent.id], "Kit Kid");
  outsider = await addAdult(db, await createFamily(db, "Other Family"), "Ozzie Outsider");

  await claim(db, await addItem(db, owner), owner, aunt.id);
  await claim(db, await addItem(db, kid), kid, aunt.id);
});
afterAll(async () => {
  await db.$client.close();
});

describe("claimsVisibleTo", () => {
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
