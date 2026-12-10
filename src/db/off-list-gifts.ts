import { and, asc, eq, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./client";
import type { MemberId, OffListGiftId } from "./ids";
import { members, offListGifts } from "./schema";

export type VisibleOffListGift = {
  id: OffListGiftId;
  recipientMemberId: MemberId;
  giverMemberId: MemberId;
  giverName: string;
  title: string;
  note: string | null;
  url: string | null;
};

/** Only the gifts the viewer bought, as on their shopping list (DER-105). */
export type GivenByViewer = { givenBy: "viewer" };

/**
 * The one read path for gifts bought off someone's list (DER-90). Redaction is in the query
 * itself, as in claimsVisibleTo, so a caller can't fetch them and forget to filter:
 * - the recipient gets nothing (a kid never signs in, so a kid's gifts are seen only by the rest
 *   of the family, their managers included);
 * - a viewer outside the recipient's family gets nothing.
 *
 * By default a viewer sees every giver's gifts for `recipient`, as on the member page. With
 * `{ givenBy: "viewer" }` the query keeps only the gifts `viewer` bought, and may then read them
 * for every recipient at once (`"anyone"`); the two rules above still hold.
 */
export async function offListGiftsVisibleTo(
  db: Db,
  viewer: MemberId,
  recipient: MemberId,
): Promise<VisibleOffListGift[]>;
export async function offListGiftsVisibleTo(
  db: Db,
  viewer: MemberId,
  recipient: MemberId | "anyone",
  only: GivenByViewer,
): Promise<VisibleOffListGift[]>;
export async function offListGiftsVisibleTo(
  db: Db,
  viewer: MemberId,
  recipient: MemberId | "anyone",
  only?: GivenByViewer,
): Promise<VisibleOffListGift[]> {
  // The types already forbid this; a cast or a plain-JS caller doesn't get every giver's gifts
  // for the whole family either.
  if (recipient === "anyone" && only?.givenBy !== "viewer") {
    throw new Error('offListGiftsVisibleTo: "anyone" needs { givenBy: "viewer" }');
  }
  const giver = alias(members, "giver");
  const viewerMember = alias(members, "viewer");
  return db
    .select({
      id: offListGifts.id,
      recipientMemberId: offListGifts.recipientMemberId,
      giverMemberId: offListGifts.giverMemberId,
      giverName: giver.displayName,
      title: offListGifts.title,
      note: offListGifts.note,
      url: offListGifts.url,
    })
    .from(offListGifts)
    .innerJoin(giver, eq(giver.id, offListGifts.giverMemberId))
    .innerJoin(
      viewerMember,
      and(eq(viewerMember.id, viewer), eq(viewerMember.familyId, offListGifts.familyId)),
    )
    .where(
      and(
        recipient === "anyone" ? undefined : eq(offListGifts.recipientMemberId, recipient),
        ne(offListGifts.recipientMemberId, viewer),
        only?.givenBy === "viewer" ? eq(offListGifts.giverMemberId, viewer) : undefined,
      ),
    )
    .orderBy(asc(offListGifts.createdAt), asc(offListGifts.id));
}
