import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./client";
import type { ClaimId, ItemId, MemberId } from "./ids";
import { claimContributors, claims, members } from "./schema";

/** Someone who chipped in on a group gift. */
export type VisibleContributor = { memberId: MemberId; name: string };

export type VisibleClaim = {
  itemId: ItemId;
  claimerMemberId: MemberId;
  claimerName: string;
  bought: boolean;
  chipInOpen: boolean;
  /** Who chipped in, earliest first. Empty for a gift one person is getting. */
  contributors: VisibleContributor[];
};

/**
 * The one read path for claims on a list, their bought state and contributors
 * included. Redaction is in the query itself, so a caller can't fetch claims
 * and forget to filter them:
 * - the list owner gets nothing (a kid never signs in, so a kid's list is
 *   never viewed by its owner and its managers see claims like anyone else);
 * - a viewer outside the owner's family gets nothing.
 * src/claims/redaction.ts builds the typed Owner/Viewer DTOs on top of this.
 */
export async function claimsVisibleTo(
  db: Db,
  viewer: MemberId,
  listOwner: MemberId,
): Promise<VisibleClaim[]> {
  const viewerMember = alias(members, "viewer");
  const rows = await db
    .select({
      id: claims.id,
      itemId: claims.itemId,
      claimerMemberId: claims.claimerMemberId,
      claimerName: members.displayName,
      boughtAt: claims.boughtAt,
      chipInOpen: claims.chipInOpen,
    })
    .from(claims)
    .innerJoin(members, eq(members.id, claims.claimerMemberId))
    .innerJoin(
      viewerMember,
      and(eq(viewerMember.id, viewer), eq(viewerMember.familyId, claims.familyId)),
    )
    .where(and(eq(claims.ownerMemberId, listOwner), ne(claims.ownerMemberId, viewer)))
    .orderBy(claims.createdAt);
  // Only claims that passed the filter above: their ids are the whole scope of this second read.
  const contributors = rows.length
    ? await contributorsOf(
        db,
        rows.map((r) => r.id),
      )
    : [];
  return rows.map(({ id, boughtAt, ...claim }) => ({
    ...claim,
    bought: boughtAt !== null,
    contributors: contributors
      .filter((c) => c.claimId === id)
      .map(({ memberId, name }) => ({ memberId, name })),
  }));
}

/** Contributors of `claimIds`, earliest first. Callers pass only claims the viewer may see. */
export function contributorsOf(db: Db, claimIds: ClaimId[]) {
  return db
    .select({
      claimId: claimContributors.claimId,
      memberId: claimContributors.memberId,
      name: members.displayName,
    })
    .from(claimContributors)
    .innerJoin(members, eq(members.id, claimContributors.memberId))
    .where(inArray(claimContributors.claimId, claimIds))
    .orderBy(asc(claimContributors.createdAt), asc(members.createdAt));
}
