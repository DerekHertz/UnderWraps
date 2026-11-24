import { and, eq, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./client";
import type { ItemId, MemberId } from "./ids";
import { claims, members } from "./schema";

export type VisibleClaim = {
  itemId: ItemId;
  claimerMemberId: MemberId;
  claimerName: string;
};

/**
 * The one read path for claims. Redaction is in the query itself, so a
 * caller can't fetch claims and forget to filter them:
 * - the list owner gets nothing (a kid never signs in, so a kid's list is
 *   never viewed by its owner and its managers see claims like anyone else);
 * - a viewer outside the owner's family gets nothing.
 * #9 builds the typed Owner/Viewer DTOs on top of this.
 */
export async function claimsVisibleTo(
  db: Db,
  viewer: MemberId,
  listOwner: MemberId,
): Promise<VisibleClaim[]> {
  const viewerMember = alias(members, "viewer");
  return db
    .select({
      itemId: claims.itemId,
      claimerMemberId: claims.claimerMemberId,
      claimerName: members.displayName,
    })
    .from(claims)
    .innerJoin(members, eq(members.id, claims.claimerMemberId))
    .innerJoin(
      viewerMember,
      and(eq(viewerMember.id, viewer), eq(viewerMember.familyId, claims.familyId)),
    )
    .where(and(eq(claims.ownerMemberId, listOwner), ne(claims.ownerMemberId, viewer)))
    .orderBy(claims.createdAt);
}
