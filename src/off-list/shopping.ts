import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import type { ShoppingList, ShoppingPerson, ShoppingTotals } from "@/claims/totals";
import type { Db } from "@/db";
import type { FamilyId, MemberId, OffListGiftId } from "@/db/ids";
import { offListGiftsVisibleTo } from "@/db/off-list-gifts";
import { members } from "@/db/schema";

// The gifts the viewer bought off other people's lists, on their shopping list (DER-105). Read only
// through offListGiftsVisibleTo, one family member at a time, and only the viewer's own entries are
// kept: someone else's stay on the member page. That query answers nothing about the viewer's own
// gifts, so nobody's shopping list ever holds a gift bought for them.

type Viewer = { id: MemberId; familyId: FamilyId };

/** A gift the viewer bought for someone, not on their list. `giverId` is always the viewer's. */
export type MyOffListGift = {
  id: OffListGiftId;
  title: string;
  note: string | null;
  url: string | null;
  giverId: MemberId;
};

export type GivenTo = { person: { id: MemberId; displayName: string }; gifts: MyOffListGift[] };

/**
 * Everyone else in the viewer's family, oldest first as on the shopping list, each with the gifts
 * the viewer bought them off their list.
 */
export async function offListGiftsIGave(db: Db, viewer: Viewer): Promise<GivenTo[]> {
  const others = await db
    .select({ id: members.id, displayName: members.displayName })
    .from(members)
    .where(and(eq(members.familyId, viewer.familyId), ne(members.id, viewer.id)))
    .orderBy(asc(members.createdAt), asc(members.id));
  return Promise.all(
    others.map(async (person) => {
      const visible = await offListGiftsVisibleTo(db, viewer.id, person.id);
      const gifts = visible
        .filter((gift) => gift.giverMemberId === viewer.id)
        .map(({ id, title, note, url, giverMemberId }) => ({
          id,
          title,
          note,
          url,
          giverId: giverMemberId,
        }));
      return { person, gifts };
    }),
  );
}

export type ShoppingTabPerson = ShoppingPerson & { offList: MyOffListGift[] };

/** The shopping tab: the shopping list, plus the viewer's off-list gifts under each person. */
export type ShoppingTab = { people: ShoppingTabPerson[]; totals: ShoppingTotals };

/**
 * `list` with the viewer's off-list gifts beside each person's claims, and anyone they bought only
 * off-list gifts for added in family order. The totals stay the claims' own.
 */
export function withOffListGifts(list: ShoppingList, given: GivenTo[]): ShoppingTab {
  const order = new Map(given.map(({ person }, index) => [person.id, index]));
  const gifts = new Map(given.map(({ person, gifts }) => [person.id, gifts]));
  const people: ShoppingTabPerson[] = list.people.map((person) => ({
    ...person,
    offList: gifts.get(person.id) ?? [],
  }));
  const listed = new Set(people.map((person) => person.id));
  for (const { person, gifts } of given) {
    if (gifts.length > 0 && !listed.has(person.id)) {
      people.push({ ...person, entries: [], offList: gifts });
    }
  }
  const rank = (id: MemberId) => order.get(id) ?? given.length;
  people.sort((a, b) => rank(a.id) - rank(b.id));
  return { people, totals: list.totals };
}
