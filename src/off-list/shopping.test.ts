import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { getShoppingList } from "@/claims/shopping";
import type { MemberId } from "@/db/ids";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import {
  addAdult,
  addItem,
  addKid,
  claim,
  createFamily,
  nextMillisecond,
  type TestMember,
} from "@/db/test-fixtures";
import { offListInput } from "./input";
import { offListGiftsIGave, withOffListGifts } from "./shopping";
import { addOffListGift } from "./store";

// The gifts a giver bought off people's lists, on their shopping list (DER-105), on a fresh PGlite
// database (fake people only).

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

const adult = (m: TestMember): AdultMember => ({ id: m.id, familyId: m.familyId, kind: "adult" });
const input = (title: string) => offListInput.parse({ title, url: "", note: "" });

async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  // Family order is (created_at, id); each waits a millisecond so the order is the one written.
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  await nextMillisecond();
  const ben = await addAdult(db, familyId, "Ben Okafor");
  await nextMillisecond();
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  await nextMillisecond();
  const maya = await addKid(db, familyId, [ann.id], "Maya");
  return { familyId, ann, ben, cal, maya };
}

/** `viewer`'s shopping tab, as getMyShoppingList builds it, as [name, claims, off-list] rows. */
async function shoppingTab(viewer: TestMember) {
  const [list, given] = await Promise.all([
    getShoppingList(db, viewer),
    offListGiftsIGave(db, viewer),
  ]);
  return withOffListGifts(list, given);
}

async function rows(viewer: TestMember) {
  const tab = await shoppingTab(viewer);
  return tab.people.map((p) => [
    p.displayName,
    p.entries.map((e) => e.title),
    p.offList.map((g) => g.title),
  ]);
}

describe("off-list gifts on the shopping list", () => {
  it("shows the giver their own, beside their claims, and adds anyone they got only those for", async () => {
    const { ann, ben, cal, maya } = await whitfields();
    const socks = await addItem(db, ann, { title: "Merino socks" });
    await claim(db, socks, ann, ben.id);
    await addOffListGift(db, adult(ben), ann.id, input("Scarf"));
    await nextMillisecond();
    await addOffListGift(db, adult(ben), ann.id, input("Mug"));
    await addOffListGift(db, adult(ben), maya.id, input("Kite"));
    // Cal's gift for Ann stays on Ann's member page.
    await addOffListGift(db, adult(cal), ann.id, input("Bird feeder"));

    expect(await rows(ben)).toEqual([
      ["Ann Whitfield", ["Merino socks"], ["Scarf", "Mug"]],
      ["Maya", [], ["Kite"]],
    ]);
    const tab = await shoppingTab(ben);
    expect(tab.people[0].offList.map((g) => g.giverId)).toEqual([ben.id, ben.id]);
    // The totals are the claims' own: an off-list gift has no price, and isn't a claim.
    expect(tab.totals).toEqual((await getShoppingList(db, ben)).totals);
    expect(JSON.stringify(tab)).not.toContain("Bird feeder");
    expect(JSON.stringify(tab)).not.toContain(cal.id);

    expect(await rows(cal)).toEqual([["Ann Whitfield", [], ["Bird feeder"]]]);
  });

  it("never holds a gift bought for the viewer, however many there are", async () => {
    const { ann, ben, cal } = await whitfields();
    await addOffListGift(db, adult(ben), ann.id, input("Scarf"));
    await addOffListGift(db, adult(cal), ann.id, input("Bird feeder"));
    const before = await shoppingTab(ann);
    expect(before).toEqual({
      people: [],
      totals: { claimed: 0, recipients: 0, bought: 0, spentCents: 0, unpriced: 0, group: 0 },
    });
    expect((await offListGiftsIGave(db, ann)).flatMap((g) => g.gifts)).toEqual([]);

    // Her own shopping (a claim, a gift off Ben's list) is there, and nothing for her.
    const mug = await addItem(db, ben, { title: "Ben's mug" });
    await claim(db, mug, ben, ann.id);
    await addOffListGift(db, adult(ann), cal.id, input("Cal's book"));
    expect(await rows(ann)).toEqual([
      ["Ben Okafor", ["Ben's mug"], []],
      ["Cal Whitfield", [], ["Cal's book"]],
    ]);
    const json = JSON.stringify(await shoppingTab(ann));
    for (const leak of ["Scarf", "Bird feeder", ben.id + '"}', cal.id + '"}']) {
      expect(json).not.toContain(leak);
    }
  });

  it("keeps the family order, whichever kind of gift brings a person in", async () => {
    const { ann, ben, cal, maya } = await whitfields();
    const kite = await addItem(db, maya, { title: "Kite" });
    await claim(db, kite, maya, ben.id);
    await addOffListGift(db, adult(ben), cal.id, input("Book"));
    await addOffListGift(db, adult(ben), ann.id, input("Scarf"));

    expect((await rows(ben)).map(([name]) => name)).toEqual([
      "Ann Whitfield",
      "Cal Whitfield",
      "Maya",
    ]);
  });

  it("never reaches into another family", async () => {
    const { ann, ben } = await whitfields();
    await addOffListGift(db, adult(ben), ann.id, input("Scarf"));
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Ozzie Outsider");

    expect(await rows(outsider)).toEqual([]);
    // Ben's own id, read as a member of another family.
    const elsewhere = { ...ben, familyId: outsider.familyId };
    expect((await offListGiftsIGave(db, elsewhere)).flatMap((g) => g.gifts)).toEqual([]);
  });

  it("puts someone the list doesn't know last, rather than dropping them", () => {
    const totals = { claimed: 0, recipients: 0, bought: 0, spentCents: 0, unpriced: 0, group: 0 };
    const id = (n: string) => n as MemberId;
    const tab = withOffListGifts(
      { people: [{ id: id("x"), displayName: "Xan", entries: [] }], totals },
      [{ person: { id: id("y"), displayName: "Yel" }, gifts: [] }],
    );
    expect(tab.people).toEqual([{ id: "x", displayName: "Xan", entries: [], offList: [] }]);
  });
});
