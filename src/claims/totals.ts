// The shopping list's types and totals. Pure, so the page and the tests share one definition.

import type { MemberId } from "@/db/ids";

/**
 * solo: you claimed it and nobody else is in. organizer: you claimed it as a group gift (open to
 * chip-in, or others are in). contributor: someone else organizes it and you chipped in.
 */
export type ShoppingRole = "solo" | "organizer" | "contributor";

export type ShoppingEntry = {
  /** The claim this entry is (the viewer's, or the group gift they're in): Bought acts on it. */
  claimId: string;
  itemId: string;
  title: string;
  /** The product link, or null for a wish with none (#90). */
  url: string | null;
  /** Whole cents, or null when the wish has no price. */
  priceCents: number | null;
  imageUrl: string | null;
  /** Who claimed it: the viewer, or a group gift's organizer. Their cloth wraps it. */
  claimerId: MemberId;
  role: ShoppingRole;
  bought: boolean;
  /**
   * A group gift: still taking chip-ins or not, who organizes it, and who else is in besides you
   * and the organizer. Null when solo.
   */
  group: { open: boolean; organizerName: string; others: string[] } | null;
};

/** The gifts you're getting for one person. */
export type ShoppingPerson = { id: MemberId; displayName: string; entries: ShoppingEntry[] };

/**
 * Only the gifts you're getting on your own count: `claimed` and `bought` are those, `recipients`
 * the people they're for, and `spent` the known prices of the bought ones (`unpriced` bought ones
 * have no price to add). Group gifts, whose cost is shared outside the app, are only counted
 * (`group`), never added to spent, and someone you're only in a group gift for isn't a recipient.
 */
export type ShoppingTotals = {
  claimed: number;
  recipients: number;
  bought: number;
  spentCents: number;
  unpriced: number;
  group: number;
};

export type ShoppingList = { people: ShoppingPerson[]; totals: ShoppingTotals };

export function shoppingTotals(people: ShoppingPerson[]): ShoppingTotals {
  const entries = people.flatMap((p) => p.entries);
  const solo = entries.filter((e) => e.role === "solo");
  const bought = solo.filter((e) => e.bought);
  return {
    claimed: solo.length,
    recipients: people.filter((p) => p.entries.some((e) => e.role === "solo")).length,
    bought: bought.length,
    spentCents: bought.reduce((sum, e) => sum + (e.priceCents ?? 0), 0),
    unpriced: bought.filter((e) => e.priceCents === null).length,
    group: entries.length - solo.length,
  };
}
