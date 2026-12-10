import { describe, expect, it } from "vitest";
import { PEOPLE, WISHES, YOU } from "./family";
import {
  chipIn,
  claimWish,
  giverClaim,
  groupPeople,
  INITIAL_STATE,
  leaveChipIn,
  ownerWishes,
  setBought,
  setChipIn,
  shoppingList,
  unclaimWish,
  type DemoState,
} from "./state";

const CLAIM_WORDS = /claim|bought|group|chip|wrap|by|with/i;

function everyKey(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(everyKey);
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, v]) => [key, ...everyKey(v)]);
  }
  return [];
}

describe("demo claims", () => {
  it("lets Pip claim an open wish on someone else's list", () => {
    const state = claimWish(INITIAL_STATE, YOU, "fox-teapot");
    expect(giverClaim(state, YOU, "fox-teapot")).toEqual({
      status: "mine",
      bought: false,
      group: null,
    });
    // Everyone else giving sees who has it.
    expect(giverClaim(state, "bramble", "fox-teapot")).toMatchObject({
      status: "other",
      claimerName: "Pip",
    });
  });

  it("refuses a wish someone already has, and an unknown wish", () => {
    expect(claimWish(INITIAL_STATE, YOU, "lighthouse-puzzle")).toBe(INITIAL_STATE);
    expect(claimWish(INITIAL_STATE, YOU, "no-such-wish")).toBe(INITIAL_STATE);
  });

  it("refuses a recipient claiming their own wish", () => {
    expect(claimWish(INITIAL_STATE, "marigold", "long-socks")).toBe(INITIAL_STATE);
  });

  it("lets only the claimer unclaim or mark it bought", () => {
    const state = claimWish(INITIAL_STATE, YOU, "long-socks");
    expect(unclaimWish(state, "bramble", "long-socks")).toBe(state);
    expect(setBought(state, "bramble", "long-socks", true)).toBe(state);
    const bought = setBought(state, YOU, "long-socks", true);
    expect(giverClaim(bought, YOU, "long-socks")).toMatchObject({ status: "mine", bought: true });
    expect(giverClaim(unclaimWish(bought, YOU, "long-socks"), YOU, "long-socks")).toEqual({
      status: "open",
    });
  });

  it("does not change the state it was given", () => {
    const before = JSON.stringify(INITIAL_STATE);
    claimWish(INITIAL_STATE, YOU, "fox-teapot");
    unclaimWish(INITIAL_STATE, YOU, "cocoa-mug");
    chipIn(INITIAL_STATE, YOU, "porch-birdhouse");
    expect(JSON.stringify(INITIAL_STATE)).toBe(before);
  });
});

describe("the recipient's own view", () => {
  it("carries only the wish's own fields, after claims of every kind", () => {
    let state: DemoState = INITIAL_STATE;
    state = claimWish(state, YOU, "fox-teapot");
    state = setBought(state, YOU, "fox-teapot", true);
    state = chipIn(state, YOU, "porch-birdhouse");
    // The claims are real (a giver sees them); ownerWishes takes none, so it can't pass them on.
    expect(giverClaim(state, YOU, "fox-teapot")).toMatchObject({ status: "mine", bought: true });
    for (const owner of ["marigold", "bramble"] as const) {
      const wishes = ownerWishes(owner);
      expect(wishes.length).toBeGreaterThan(0);
      expect(everyKey(wishes).filter((key) => CLAIM_WORDS.test(key))).toEqual([]);
      for (const wish of wishes) {
        expect(Object.keys(wish).sort()).toEqual(
          ["id", "imageUrl", "priceCents", "priority", "title"].sort(),
        );
      }
    }
  });

  it("carries no claimer's name anywhere", () => {
    const state = claimWish(INITIAL_STATE, YOU, "fox-teapot");
    const shown = JSON.stringify(ownerWishes("marigold"));
    for (const person of Object.values(PEOPLE)) expect(shown).not.toContain(person.name);
    // The claim is real: a giver sees it.
    expect(JSON.stringify(giverClaim(state, "bramble", "fox-teapot"))).toContain("Pip");
  });

  it("lists every one of the owner's wishes, claimed or not", () => {
    const state = claimWish(INITIAL_STATE, YOU, "fox-teapot");
    const ids = ownerWishes("marigold").map((w) => w.id);
    expect(ids).toEqual(WISHES.filter((w) => w.owner === "marigold").map((w) => w.id));
    expect(ids).toContain("fox-teapot");
    expect(Object.keys(state.claims)).toContain("fox-teapot");
  });
});

describe("Pip's shopping list", () => {
  it("starts with what Pip already has", () => {
    const { people, totals } = shoppingList(INITIAL_STATE, YOU);
    expect(people.map((p) => p.person)).toEqual(["bramble"]);
    expect(people[0].entries.map((e) => e.wish.id)).toEqual(["cocoa-mug"]);
    expect(totals).toEqual({ claimed: 1, recipients: 1, bought: 1, spentCents: 40_00, group: 0 });
  });

  it("gains a wish when Pip claims it and loses it on unclaim", () => {
    const claimed = claimWish(INITIAL_STATE, YOU, "fox-teapot");
    const list = shoppingList(claimed, YOU);
    expect(list.people.map((p) => p.person)).toEqual(["marigold", "bramble"]);
    expect(list.people[0].entries).toMatchObject([
      { wish: { id: "fox-teapot" }, role: "solo", bought: false, group: null },
    ]);
    expect(list.totals).toMatchObject({ claimed: 2, recipients: 2, bought: 1 });

    const bought = shoppingList(setBought(claimed, YOU, "fox-teapot", true), YOU);
    expect(bought.totals.spentCents).toBe(40_00 + 48_00);

    const back = shoppingList(unclaimWish(claimed, YOU, "fox-teapot"), YOU);
    expect(back.people.map((p) => p.person)).toEqual(["bramble"]);
  });

  it("never shows other people's claims", () => {
    const ids = shoppingList(INITIAL_STATE, YOU).people.flatMap((p) =>
      p.entries.map((e) => e.wish.id),
    );
    expect(ids).not.toContain("lighthouse-puzzle");
    expect(ids).not.toContain("cat-hammock");
    expect(ids).not.toContain("porch-birdhouse");
  });

  it("counts a group gift Pip chipped in on, but never in spent", () => {
    const state = chipIn(INITIAL_STATE, YOU, "porch-birdhouse");
    expect(giverClaim(state, YOU, "porch-birdhouse")).toMatchObject({
      status: "other",
      group: { open: true, count: 2, imIn: true, names: ["Aunt Clementine", "Pip"] },
    });
    expect(groupPeople(state, YOU, "porch-birdhouse")?.map((p) => [p.name, p.you])).toEqual([
      ["Aunt Clementine", false],
      ["Pip", true],
    ]);
    const { people, totals } = shoppingList(state, YOU);
    expect(people.find((p) => p.person === "marigold")?.entries).toMatchObject([
      {
        wish: { id: "porch-birdhouse" },
        role: "contributor",
        group: { organizerName: "Aunt Clementine", others: [] },
      },
    ]);
    expect(totals).toMatchObject({ claimed: 1, group: 1, spentCents: 40_00 });

    const left = leaveChipIn(state, YOU, "porch-birdhouse");
    expect(shoppingList(left, YOU).totals.group).toBe(0);
  });

  it("only tells the people in a group gift who else is in", () => {
    const state = chipIn(INITIAL_STATE, YOU, "porch-birdhouse");
    expect(giverClaim(state, "bramble", "porch-birdhouse")).toMatchObject({
      group: { imIn: false, names: null },
    });
    expect(groupPeople(state, "bramble", "porch-birdhouse")).toBeNull();
  });

  it("makes Pip's own claim a group gift once opened to chip-in", () => {
    let state = claimWish(INITIAL_STATE, YOU, "dragon-kite");
    state = setChipIn(state, YOU, "dragon-kite", true);
    const entry = shoppingList(state, YOU).people.find((p) => p.person === "bramble")!.entries[0];
    expect(entry).toMatchObject({ role: "organizer", group: { open: true, others: [] } });
    expect(chipIn(state, YOU, "dragon-kite")).toBe(state);
  });
});
