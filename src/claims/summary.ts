// The family home's one-card summary of your shopping list. Pure, so it can be tested on its own.

import { firstName } from "@/lists/labels";
import { joinNames } from "@/ui/claim";
import type { ShoppingList } from "./totals";

/**
 * "You're getting 2 gifts" / "for Ruth and Tom · 1 bought · in on 1 group gift for Daniel". Each
 * count is said with the names of the people those same gifts are for: your own gifts with whoever
 * you're getting them for, group gifts with whoever those are for. Someone can be in both.
 */
export function shoppingSummary({ people }: ShoppingList): { heading: string; line: string } {
  const forSolo = people.filter((p) => p.entries.some((e) => e.role === "solo"));
  const forGroup = people.filter((p) => p.entries.some((e) => e.role !== "solo"));
  const entries = people.flatMap((p) => p.entries);
  const solo = entries.filter((e) => e.role === "solo");
  const group = entries.length - solo.length;
  const bought = solo.filter((e) => e.bought).length;
  // First names, as the family says them: "for Ruth, Tom and Daniel".
  const names = (ps: typeof people) => joinNames(ps.map((p) => firstName(p.displayName)));

  if (solo.length > 0) {
    return {
      heading: `You're getting ${plural(solo.length, "gift")}`,
      line: [
        `for ${names(forSolo)}`,
        bought > 0 && `${bought} bought`,
        group > 0 && `in on ${plural(group, "group gift")} for ${names(forGroup)}`,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }
  if (group > 0) {
    return {
      heading: `You're in on ${plural(group, "group gift")}`,
      line: `for ${names(forGroup)}`,
    };
  }
  return {
    heading: "Nothing to buy yet",
    line: "Open someone's list and pick a gift. It shows up here.",
  };
}

function plural(n: number, one: string) {
  return `${n} ${n === 1 ? one : `${one}s`}`;
}
