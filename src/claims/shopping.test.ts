import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { addAdult, addItem, addKid, createFamily, type TestMember } from "@/db/test-fixtures";
import { getShoppingList } from "./shopping";
import { chipIn, claimItem, setBought, setChipIn } from "./fresh-page";
import { shoppingTotals, type ShoppingEntry, type ShoppingPerson } from "./totals";

// My shopping list (#52) on a fresh PGlite database (fake people only), and its totals.

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

const adult = (m: TestMember): AdultMember => ({ id: m.id, familyId: m.familyId, kind: "adult" });

function entry(over: Partial<ShoppingEntry>): ShoppingEntry {
  return {
    claimId: crypto.randomUUID(),
    itemId: crypto.randomUUID(),
    title: "Gift",
    url: "https://shop.example.test/gift",
    priceCents: 10_00,
    imageUrl: null,
    claimerId: crypto.randomUUID() as ShoppingEntry["claimerId"],
    role: "solo",
    bought: false,
    group: null,
    ...over,
  };
}

function person(displayName: string, entries: ShoppingEntry[]): ShoppingPerson {
  return { id: crypto.randomUUID() as ShoppingPerson["id"], displayName, entries };
}

describe("shoppingTotals", () => {
  it("adds up bought solo gifts with known prices; group gifts are only counted", () => {
    const group = { open: true, organizerName: "Ben", others: [] };
    const totals = shoppingTotals([
      person("Ann", [
        entry({ priceCents: 34_00, bought: true }),
        entry({ priceCents: null, bought: true }),
      ]),
      person("Cal", [entry({ priceCents: 26_50 }), entry({ priceCents: null })]),
      person("Maya", [
        entry({ priceCents: 300_00, bought: true, role: "organizer", group }),
        entry({ priceCents: 89_00, bought: true, role: "contributor", group }),
      ]),
    ]);

    expect(totals).toEqual({
      claimed: 4,
      recipients: 2,
      bought: 2,
      spentCents: 34_00,
      unpriced: 1,
      group: 2,
    });
  });

  it("counts as a recipient only someone you're getting a gift for on your own", () => {
    const group = { open: true, organizerName: "Ben", others: [] };
    const totals = shoppingTotals([
      person("Ann", [entry({})]),
      person("Maya", [entry({ role: "contributor", group })]),
    ]);

    expect(totals).toEqual(expect.objectContaining({ claimed: 1, recipients: 1, group: 1 }));
  });

  it("is all zeros for an empty list", () => {
    expect(shoppingTotals([])).toEqual({
      claimed: 0,
      recipients: 0,
      bought: 0,
      spentCents: 0,
      unpriced: 0,
      group: 0,
    });
  });
});

describe("getShoppingList", () => {
  it("lists your claims and the group gifts you're in, by person, and nobody else's", async () => {
    const familyId = await createFamily(db, "Whitfield");
    const ann = await addAdult(db, familyId, "Ann Whitfield");
    const ben = await addAdult(db, familyId, "Ben Okafor");
    const cal = await addAdult(db, familyId, "Cal Whitfield");
    const maya = await addKid(db, familyId, [ann.id], "Maya");
    const v60 = await addItem(db, ann, { title: "Hario V60", priceCents: 34_00 });
    const puzzle = await addItem(db, ann, { title: "Puzzle", priceCents: null });
    const mixer = await addItem(db, ann, { title: "Stand mixer", priceCents: 300_00 });
    const lego = await addItem(db, maya, { title: "LEGO treehouse", priceCents: 89_00 });
    const kite = await addItem(db, maya, { title: "Kite", priceCents: 18_00 });
    // Ben: two solo gifts for Ann (one bought, no price), organizes the mixer; Cal chips in.
    await claimItem(db, adult(ben), v60);
    await claimItem(db, adult(ben), puzzle);
    await setBought(db, adult(ben), puzzle, true);
    await claimItem(db, adult(ben), mixer);
    await setChipIn(db, adult(ben), mixer, true);
    await chipIn(db, adult(cal), mixer);
    // Cal organizes the LEGO and Ben chips in; the kite is Cal's alone.
    await claimItem(db, adult(cal), lego);
    await setChipIn(db, adult(cal), lego, true);
    await chipIn(db, adult(ben), lego);
    await claimItem(db, adult(cal), kite);

    const bens = await getShoppingList(db, ben);

    expect(bens.people.map((p) => [p.displayName, p.entries.map((e) => e.title)])).toEqual([
      ["Ann Whitfield", ["Hario V60", "Puzzle", "Stand mixer"]],
      ["Maya", ["LEGO treehouse"]],
    ]);
    const all = bens.people.flatMap((p) => p.entries);
    expect(all.map(({ title, role, bought, group }) => ({ title, role, bought, group }))).toEqual([
      { title: "Hario V60", role: "solo", bought: false, group: null },
      { title: "Puzzle", role: "solo", bought: true, group: null },
      {
        title: "Stand mixer",
        role: "organizer",
        bought: false,
        group: { open: true, organizerName: "Ben Okafor", others: ["Cal Whitfield"] },
      },
      {
        title: "LEGO treehouse",
        role: "contributor",
        bought: false,
        group: { open: true, organizerName: "Cal Whitfield", others: [] },
      },
    ]);
    // Each is wrapped in its claimer's cloth: Ben's own, or Cal's for the group gift he organizes.
    expect(all.map((e) => e.claimerId)).toEqual([ben.id, ben.id, ben.id, cal.id]);
    // Two solo gifts, both for Ann: one recipient, though Maya's group gift lists her too.
    expect(bens.totals).toEqual({
      claimed: 2,
      recipients: 1,
      bought: 1,
      spentCents: 0,
      unpriced: 1,
      group: 2,
    });

    // Ann claimed nothing and is in no group.
    expect(await getShoppingList(db, ann)).toEqual({
      people: [],
      totals: { claimed: 0, recipients: 0, bought: 0, spentCents: 0, unpriced: 0, group: 0 },
    });
  });

  it("never shows a giver anything about their own wishes, however claimed", async () => {
    const familyId = await createFamily(db, "Okafor");
    const ann = await addAdult(db, familyId, "Ann Okafor");
    const ben = await addAdult(db, familyId, "Ben Okafor");
    const cal = await addAdult(db, familyId, "Cal Okafor");
    // Ann's wishes: Ben claims one and buys it; Ben organizes another, Cal chips in.
    const scarf = await addItem(db, ann, { title: "Ann's scarf" });
    const lamp = await addItem(db, ann, { title: "Ann's lamp" });
    await claimItem(db, adult(ben), scarf);
    await setBought(db, adult(ben), scarf, true);
    await claimItem(db, adult(ben), lamp);
    await setChipIn(db, adult(ben), lamp, true);
    await chipIn(db, adult(cal), lamp);
    // Ann is a giver too: a solo gift for Ben, and in on Cal's group gift for Ben.
    const mug = await addItem(db, ben, { title: "Ben's mug" });
    const kite = await addItem(db, ben, { title: "Ben's kite" });
    await claimItem(db, adult(ann), mug);
    await claimItem(db, adult(cal), kite);
    await setChipIn(db, adult(cal), kite, true);
    await chipIn(db, adult(ann), kite);

    const anns = await getShoppingList(db, ann);
    expect(anns.people.map((p) => [p.id, p.entries.map((e) => e.title)])).toEqual([
      [ben.id, ["Ben's mug", "Ben's kite"]],
    ]);
    const all = JSON.stringify(anns);
    expect(all).not.toContain("Ann's");
    expect(all).not.toContain(scarf);
    expect(all).not.toContain(lamp);
    // Who wraps each: Ann herself, and Cal for his group gift. Never a giver on Ann's own wishes.
    expect(anns.people[0].entries.map((e) => e.claimerId)).toEqual([ann.id, cal.id]);
  });

  it("never reaches into another family", async () => {
    const familyId = await createFamily(db, "Castillo");
    const ozzie = await addAdult(db, familyId, "Ozzie Castillo");
    const pia = await addAdult(db, familyId, "Pia Castillo");
    await claimItem(db, adult(ozzie), await addItem(db, pia));
    const outsider = await addAdult(db, await createFamily(db, "Elsewhere"), "Quinn");

    // Ozzie's own id, but read as a member of another family.
    expect(
      (await getShoppingList(db, { id: ozzie.id, familyId: outsider.familyId })).people,
    ).toEqual([]);
    expect((await getShoppingList(db, ozzie)).people).toHaveLength(1);
  });
});
