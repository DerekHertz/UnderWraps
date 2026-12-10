import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import type { MemberId } from "./ids";
import { offListGiftsVisibleTo } from "./off-list-gifts";
import { createTestDb } from "./pglite";
import { offListGifts } from "./schema";
import {
  addAdult,
  addKid,
  createFamily,
  nextMillisecond,
  PG,
  pgError,
  type TestMember,
} from "./test-fixtures";
import { createTestDatabase } from "./test-postgres";

// Who can read a gift bought off someone's list (DER-90). The redaction is in SQL, so these run on
// PGlite always and on a real Postgres server as well when TEST_POSTGRES_URL is set (CI sets it).
// The table's own rules (giver an adult in the recipient's family, never the recipient) are checked
// here too, since nothing else may write it directly.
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

function gift(giver: TestMember, recipient: TestMember, title: string) {
  return {
    familyId: recipient.familyId,
    recipientMemberId: recipient.id,
    giverMemberId: giver.id,
    title,
    note: `${title} note`,
    url: `https://shop.example.test/${encodeURIComponent(title)}`,
  };
}

describe.each(engines)("on $name", ({ open }) => {
  let opened: Opened | undefined;
  let db: Db;
  let owner: TestMember;
  let parent: TestMember;
  let kid: TestMember;
  let aunt: TestMember;
  let outsider: TestMember;
  let outsiderCousin: TestMember;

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
    outsiderCousin = await addAdult(db, otherFamilyId, "Olive Outsider");

    // One statement each, a millisecond apart: a statement's rows share its now(), PGlite's now()
    // is only millisecond-precise, and the list shows oldest first.
    for (const row of [
      gift(aunt, owner, "Scarf for Owen"),
      gift(parent, owner, "Book for Owen"),
      gift(aunt, kid, "Kite for Kit"),
      gift(aunt, parent, "Mug for Pat"),
      gift(outsiderCousin, outsider, "Hat for Ozzie"),
    ]) {
      await nextMillisecond();
      await db.insert(offListGifts).values(row);
    }
  });

  afterAll(async () => {
    await opened?.close();
  });

  const titles = async (viewer: MemberId, recipient: MemberId) =>
    (await offListGiftsVisibleTo(db, viewer, recipient)).map((g) => g.title);

  it.skipIf(!open)("the recipient's own queries never return a gift for them", async () => {
    expect(await offListGiftsVisibleTo(db, owner.id, owner.id)).toEqual([]);
    expect(await offListGiftsVisibleTo(db, parent.id, parent.id)).toEqual([]);
  });

  it.skipIf(!open)("everyone else in the family sees them, with who bought each", async () => {
    expect(await offListGiftsVisibleTo(db, aunt.id, owner.id)).toEqual([
      {
        id: expect.any(String),
        recipientMemberId: owner.id,
        giverMemberId: aunt.id,
        giverName: "Avery Aunt",
        title: "Scarf for Owen",
        note: "Scarf for Owen note",
        url: "https://shop.example.test/Scarf%20for%20Owen",
      },
      expect.objectContaining({ giverMemberId: parent.id, title: "Book for Owen" }),
    ]);
    expect(await titles(parent.id, owner.id)).toEqual(["Scarf for Owen", "Book for Owen"]);
    expect(await titles(owner.id, parent.id)).toEqual(["Mug for Pat"]);
  });

  it.skipIf(!open)("a member of another family never sees them", async () => {
    for (const recipient of [owner, parent, kid]) {
      expect(await titles(outsider.id, recipient.id)).toEqual([]);
      expect(await titles(outsiderCousin.id, recipient.id)).toEqual([]);
    }
    expect(await titles(aunt.id, outsider.id)).toEqual([]);
    expect(await titles(outsiderCousin.id, outsider.id)).toEqual(["Hat for Ozzie"]);
  });

  it.skipIf(!open)(
    "a managed kid never sees gifts about themselves; their manager does",
    async () => {
      expect(await offListGiftsVisibleTo(db, kid.id, kid.id)).toEqual([]);
      expect(await titles(parent.id, kid.id)).toEqual(["Kite for Kit"]);
      expect(await titles(owner.id, kid.id)).toEqual(["Kite for Kit"]);
    },
  );

  // The shopping list's read (DER-105): the giver filter is in the query, not left to the caller.
  it.skipIf(!open)("given by the viewer: only the viewer's own gifts, in SQL", async () => {
    const mine = async (viewer: MemberId, recipient: MemberId | "anyone") =>
      (await offListGiftsVisibleTo(db, viewer, recipient, { givenBy: "viewer" })).map((g) => [
        g.giverMemberId,
        g.recipientMemberId,
        g.title,
      ]);
    // Two givers bought for Owen; each reads back only their own.
    expect(await mine(aunt.id, owner.id)).toEqual([[aunt.id, owner.id, "Scarf for Owen"]]);
    expect(await mine(parent.id, owner.id)).toEqual([[parent.id, owner.id, "Book for Owen"]]);
    // For everyone at once, still only the viewer's, and still never a gift for the viewer.
    expect(await mine(aunt.id, "anyone")).toEqual([
      [aunt.id, owner.id, "Scarf for Owen"],
      [aunt.id, kid.id, "Kite for Kit"],
      [aunt.id, parent.id, "Mug for Pat"],
    ]);
    expect(await mine(parent.id, "anyone")).toEqual([[parent.id, owner.id, "Book for Owen"]]);
    expect(await mine(owner.id, "anyone")).toEqual([]);
    expect(await mine(owner.id, parent.id)).toEqual([]);
    expect(await mine(parent.id, parent.id)).toEqual([]);
    // Nor across families, nor for an unknown viewer.
    expect(await mine(outsider.id, "anyone")).toEqual([]);
    expect(await mine(outsiderCousin.id, "anyone")).toEqual([
      [outsiderCousin.id, outsider.id, "Hat for Ozzie"],
    ]);
    expect(await mine(crypto.randomUUID() as MemberId, "anyone")).toEqual([]);
    // The member page's read is unchanged: every giver's.
    expect(await titles(aunt.id, owner.id)).toEqual(["Scarf for Owen", "Book for Owen"]);
  });

  it.skipIf(!open)("refuses every recipient at once unless only the viewer's own", async () => {
    const read = offListGiftsVisibleTo as (...args: unknown[]) => Promise<unknown>;
    for (const only of [undefined, {}, { givenBy: "anyone" }]) {
      await expect(read(db, aunt.id, "anyone", only)).rejects.toThrow(
        '"anyone" needs { givenBy: "viewer" }',
      );
    }
  });

  it.skipIf(!open)("an unknown viewer or recipient gets nothing", async () => {
    const nobody = crypto.randomUUID() as MemberId;
    expect(await titles(nobody, owner.id)).toEqual([]);
    expect(await titles(aunt.id, nobody)).toEqual([]);
  });

  it.skipIf(!open)("the giver is never the recipient, a kid, or outside the family", async () => {
    expect(await pgError(db.insert(offListGifts).values(gift(owner, owner, "Self")))).toEqual({
      code: PG.checkViolation,
      constraint: "off_list_gifts_not_own",
    });
    expect(await pgError(db.insert(offListGifts).values(gift(kid, owner, "From Kit")))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "off_list_gifts_giver_fk",
    });
    expect(await pgError(db.insert(offListGifts).values(gift(outsider, owner, "Across")))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "off_list_gifts_giver_fk",
    });
    expect(
      await pgError(db.insert(offListGifts).values({ ...gift(aunt, owner, "x"), title: "  " })),
    ).toEqual({ code: PG.checkViolation, constraint: "off_list_gifts_title_length" });
    expect(
      await pgError(
        db.insert(offListGifts).values({ ...gift(aunt, owner, "x"), url: "javascript:alert(1)" }),
      ),
    ).toEqual({ code: PG.checkViolation, constraint: "off_list_gifts_url_http" });
  });
});
