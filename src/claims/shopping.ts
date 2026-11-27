import "server-only";
import { and, asc, eq, exists, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { contributorsOf } from "@/db/claims";
import type { Db } from "@/db";
import { claimContributors, claims, items, members } from "@/db/schema";
import type { Viewer } from "@/lists/listView";
import {
  shoppingTotals,
  type ShoppingEntry,
  type ShoppingList,
  type ShoppingPerson,
} from "./totals";

/**
 * `/shopping`: every gift `viewer` is getting, their own claims and the group gifts they chipped in
 * on, grouped by the person it's for (oldest family member first) in list order. Only the viewer's
 * own claims and group gifts they're in: never anything about the viewer's own wishes, which the
 * schema keeps them from claiming or joining.
 */
export async function getShoppingList(db: Db, viewer: Viewer): Promise<ShoppingList> {
  const owner = alias(members, "owner");
  const organizer = alias(members, "organizer");
  const imIn = exists(
    db
      .select({ one: claimContributors.memberId })
      .from(claimContributors)
      .where(
        and(eq(claimContributors.claimId, claims.id), eq(claimContributors.memberId, viewer.id)),
      ),
  );
  const rows = await db
    .select({
      claimId: claims.id,
      itemId: items.id,
      title: items.title,
      url: items.url,
      priceCents: items.priceCents,
      ownerId: owner.id,
      ownerName: owner.displayName,
      organizerId: claims.claimerMemberId,
      organizerName: organizer.displayName,
      boughtAt: claims.boughtAt,
      chipInOpen: claims.chipInOpen,
    })
    .from(claims)
    .innerJoin(items, eq(items.id, claims.itemId))
    .innerJoin(owner, eq(owner.id, claims.ownerMemberId))
    .innerJoin(organizer, eq(organizer.id, claims.claimerMemberId))
    .where(
      and(eq(claims.familyId, viewer.familyId), or(eq(claims.claimerMemberId, viewer.id), imIn)),
    )
    .orderBy(asc(owner.createdAt), asc(owner.id), asc(items.seq));
  const contributors = rows.length
    ? await contributorsOf(
        db,
        rows.map((r) => r.claimId),
      )
    : [];

  const people: ShoppingPerson[] = [];
  const entries: ShoppingEntry[] = [];
  for (const row of rows) {
    const contributing = contributors.filter((c) => c.claimId === row.claimId);
    const others = contributing.filter((c) => c.memberId !== viewer.id).map((c) => c.name);
    const mine = row.organizerId === viewer.id;
    const isGroup = row.chipInOpen || contributing.length > 0;
    const entry: ShoppingEntry = {
      itemId: row.itemId,
      title: row.title,
      url: row.url,
      priceCents: row.priceCents,
      role: !mine ? "contributor" : isGroup ? "organizer" : "solo",
      bought: row.boughtAt !== null,
      group: isGroup ? { open: row.chipInOpen, organizerName: row.organizerName, others } : null,
    };
    entries.push(entry);
    const last = people.at(-1);
    if (last?.id === row.ownerId) last.entries.push(entry);
    else people.push({ id: row.ownerId, displayName: row.ownerName, entries: [entry] });
  }
  return { people, totals: shoppingTotals(entries) };
}
