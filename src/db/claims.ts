import { and, count, eq, ne, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./client";
import type { ClaimId, ItemId, MemberId } from "./ids";
import { claimContributors, claims, members } from "./schema";

/** Someone who chipped in on a group gift. */
export type VisibleContributor = { memberId: MemberId; name: string };

export type VisibleClaim = {
  id: ClaimId;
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
      contributors: contributorsOfClaim(),
    })
    .from(claims)
    .innerJoin(members, eq(members.id, claims.claimerMemberId))
    .innerJoin(
      viewerMember,
      and(eq(viewerMember.id, viewer), eq(viewerMember.familyId, claims.familyId)),
    )
    .where(and(eq(claims.ownerMemberId, listOwner), ne(claims.ownerMemberId, viewer)))
    .orderBy(claims.createdAt);
  return rows.map(({ boughtAt, ...claim }) => ({ ...claim, bought: boughtAt !== null }));
}

/**
 * How many wishes on each list someone is getting, for the family home's "3 still open". The same
 * redaction as claimsVisibleTo, in the query: never the viewer's own list (an owner gets no count
 * of their own wishes, not even a zero), and nothing outside the viewer's family. A kid's list
 * counts like anyone else's, so the kid's managers see it.
 */
export async function claimedCountsVisibleTo(
  db: Db,
  viewer: MemberId,
): Promise<Map<MemberId, number>> {
  const viewerMember = alias(members, "viewer");
  const rows = await db
    .select({ ownerId: claims.ownerMemberId, n: count() })
    .from(claims)
    .innerJoin(
      viewerMember,
      and(eq(viewerMember.id, viewer), eq(viewerMember.familyId, claims.familyId)),
    )
    .where(ne(claims.ownerMemberId, viewer))
    .groupBy(claims.ownerMemberId);
  return new Map(rows.map((r) => [r.ownerId, r.n]));
}

/**
 * The contributors of the outer query's claim row, earliest first, as a column of that query. It
 * is a subquery of the statement that decides which claims the viewer may see, never a second
 * read: one statement sees one snapshot, so the names belong to the same moment as the check that
 * let the viewer see them. Two reads would let a contributor who left in between see whoever
 * joined after them.
 */
export function contributorsOfClaim(): SQL<VisibleContributor[]> {
  const contributor = alias(members, "contributor");
  return sql<VisibleContributor[]>`coalesce((
    select json_agg(
      json_build_object('memberId', ${claimContributors.memberId}, 'name', ${contributor.displayName})
      order by ${claimContributors.createdAt}, ${contributor.createdAt}
    )
    from ${claimContributors}
    inner join ${members} as ${sql.identifier("contributor")}
      on ${contributor.id} = ${claimContributors.memberId}
    where ${claimContributors.claimId} = ${claims.id}
  ), '[]'::json)`;
}
