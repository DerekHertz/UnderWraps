import { describe, expect, it } from "vitest";
import { shoppingSummary } from "./summary";
import { shoppingTotals, type ShoppingEntry, type ShoppingPerson } from "./totals";

function entry(role: ShoppingEntry["role"], bought = false): ShoppingEntry {
  return {
    claimId: crypto.randomUUID(),
    itemId: crypto.randomUUID(),
    title: "Gift",
    url: "https://shop.example.test/gift",
    priceCents: 10_00,
    imageUrl: null,
    claimerId: crypto.randomUUID() as ShoppingEntry["claimerId"],
    role,
    bought,
    group: role === "solo" ? null : { open: true, organizerName: "Ann Example", others: [] },
  };
}

function summary(...people: [string, ShoppingEntry[]][]) {
  const list: ShoppingPerson[] = people.map(([displayName, entries]) => ({
    id: crypto.randomUUID() as ShoppingPerson["id"],
    displayName,
    entries,
  }));
  return shoppingSummary({ people: list, totals: shoppingTotals(list) });
}

describe("shoppingSummary", () => {
  it("names only the people your own gifts are for, by first name", () => {
    expect(
      summary(
        ["Ben Example", [entry("solo", true), entry("solo")]],
        ["Grandma Ruth", [entry("solo")]],
      ),
    ).toEqual({ heading: "You're getting 3 gifts", line: "for Ben and Ruth · 1 bought" });
  });

  it("a solo gift for one person and a chip-in for another are said apart", () => {
    const { heading, line } = summary(
      ["Ben Example", [entry("solo")]],
      ["Maya Example", [entry("contributor")]],
    );
    expect(`${heading} ${line}`).not.toContain("for Ben and Maya");
    expect({ heading, line }).toEqual({
      heading: "You're getting 1 gift",
      line: "for Ben · in on 1 group gift for Maya",
    });
  });

  it("someone with both a solo gift and a group gift is named in each part", () => {
    expect(
      summary(
        ["Ben Example", [entry("solo", true), entry("organizer")]],
        ["Maya Example", [entry("contributor"), entry("organizer")]],
      ),
    ).toEqual({
      heading: "You're getting 1 gift",
      line: "for Ben · 1 bought · in on 3 group gifts for Ben and Maya",
    });
  });

  it("only group gifts", () => {
    expect(summary(["Maya Example", [entry("contributor")]])).toEqual({
      heading: "You're in on 1 group gift",
      line: "for Maya",
    });
  });

  it("nothing yet", () => {
    expect(summary()).toEqual({
      heading: "Nothing to buy yet",
      line: "Open someone's list and pick a gift. It shows up here.",
    });
  });
});
