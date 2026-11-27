import { and, count, eq, sql } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { ItemId } from "@/db/ids";
import { claimContributors, claims, items } from "@/db/schema";

// Claiming, buying and chipping in, on any database handle (the app's, or a test's). The actor
// comes from the session; a client-sent item id only names the item. Results say what happened and
// nothing more: none carries a claimer, a contributor, a claim id or a time, and an item the actor
// owns answers "own_item" before anything about its claim is looked at, so its owner can't learn
// whether it is claimed, bought or a group gift.
//
// Who may do what (#9, #52). The claimer is the gift's organizer. Only they mark it bought (or not),
// open or close it to chip-in, and unclaim it. Anyone else in the item's family but its owner may
// chip in while it is open, and leave again; the organizer can't leave their own group, they
// unclaim. That includes the adult who manages a kid: the kid owns their list, and parents buying
// for their own kids is the point, so a manager may claim, organize or chip in on their kid's wish.
//
// Lock order. Every transaction here locks exactly one claim row, first, and only then touches
// that claim's contributor rows:
// - chip in and leave take the claim row FOR SHARE, so any number of them run side by side;
// - unclaim takes it FOR UPDATE, and marking bought or opening/closing chip-in update it, so each
//   waits for the chip-ins and leaves in flight and they wait for it. A chip-in that waited re-reads
//   the row, and finds it closed or gone.
// None of them locks a user, family, invite or member row. src/family/store.ts takes those, in that
// order, when someone joins, leaves or is removed, and a departure then deletes the member row,
// which cascades into their claims and contributor rows. So a departure may wait here for a claim
// lock, but nothing here waits for a departure, with one exception that can't close a cycle: a
// chip-in's foreign-key check KEY SHARE-locks the contributor's own member row, last. If that
// member is the one leaving, the chip-in waits for them to go and then answers "not_found".

export type ClaimResult =
  { ok: true } | { ok: false; reason: "already_claimed" | "own_item" | "not_found" };

/**
 * "confirm": the gift is bought or others chipped in, so unclaiming needs a second, confirmed
 * request. It says why, and only to the organizer.
 */
export type UnclaimResult =
  | { ok: true }
  | { ok: false; reason: "not_claimer" | "own_item" | "not_found" }
  | { ok: false; reason: "confirm"; bought: boolean; contributors: number };

/** Marking bought and opening or closing chip-in: the organizer's own switches. */
export type OrganizerResult =
  { ok: true } | { ok: false; reason: "not_claimer" | "own_item" | "not_found" };

/**
 * "not_open": nobody has claimed the wish, or its organizer isn't taking chip-ins. "organizer": it's
 * the actor's own claim.
 */
export type ChipInResult =
  { ok: true } | { ok: false; reason: "not_open" | "organizer" | "own_item" | "not_found" };

/** "not_in": the actor isn't (or is no longer) in this group gift. */
export type LeaveChipInResult =
  { ok: true } | { ok: false; reason: "not_in" | "organizer" | "own_item" | "not_found" };

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

type Target =
  | { ok: true; item: { ownerMemberId: AdultMember["id"] } }
  | { ok: false; reason: "own_item" | "not_found" };

/**
 * The item, if it is in the actor's family and isn't theirs. An item on another family's list is
 * "not_found", the same as one that doesn't exist.
 */
async function claimable(db: Db, actor: AdultMember, itemId: ItemId): Promise<Target> {
  const [item] = await db
    .select({ ownerMemberId: items.ownerMemberId })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.familyId, actor.familyId)));
  if (!item) return { ok: false, reason: "not_found" };
  if (item.ownerMemberId === actor.id) return { ok: false, reason: "own_item" };
  return { ok: true, item };
}

/**
 * `actor` is getting `itemId`. Anyone in the item's family may claim it except its owner. The
 * `claims_item_unique` constraint is the only thing that decides a race: the insert does nothing on
 * conflict, so of any number of concurrent claims exactly one row lands and every other caller gets
 * "already_claimed", never an error.
 */
export async function claimItem(db: Db, actor: AdultMember, itemId: ItemId): Promise<ClaimResult> {
  const target = await claimable(db, actor, itemId);
  if (!target.ok) return target;
  try {
    const inserted = await db
      .insert(claims)
      .values({
        itemId,
        ownerMemberId: target.item.ownerMemberId,
        familyId: actor.familyId,
        claimerMemberId: actor.id,
      })
      .onConflictDoNothing({ target: claims.itemId })
      .returning({ id: claims.id });
    return inserted.length === 1 ? { ok: true } : { ok: false, reason: "already_claimed" };
  } catch (error) {
    // The item was deleted between the lookup and the insert (claims_item_fk).
    if (isForeignKeyViolation(error)) return { ok: false, reason: "not_found" };
    throw error;
  }
}

/**
 * `actor` is no longer getting `itemId`. Only the organizer can take it back. A bought gift, or
 * one others chipped in on, asks first ("confirm") and goes only when `confirmed`; its contributors
 * go with it.
 */
export async function unclaimItem(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
  { confirmed = false }: { confirmed?: boolean } = {},
): Promise<UnclaimResult> {
  const target = await claimable(db, actor, itemId);
  if (!target.ok) return target;
  return db.transaction(async (tx): Promise<UnclaimResult> => {
    const [claim] = await tx
      .select({ id: claims.id, boughtAt: claims.boughtAt })
      .from(claims)
      .where(and(eq(claims.itemId, itemId), eq(claims.claimerMemberId, actor.id)))
      .for("update");
    if (!claim) return { ok: false, reason: "not_claimer" };
    const [{ n }] = await tx
      .select({ n: count() })
      .from(claimContributors)
      .where(eq(claimContributors.claimId, claim.id));
    const bought = claim.boughtAt !== null;
    if ((bought || n > 0) && !confirmed) {
      return { ok: false, reason: "confirm", bought, contributors: n };
    }
    await tx.delete(claims).where(eq(claims.id, claim.id));
    return { ok: true };
  });
}

/** The organizer marks `itemId` bought, or not bought after all. */
export function setBought(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
  bought: boolean,
): Promise<OrganizerResult> {
  // Marking it bought again keeps the first time; marking it not bought clears it.
  const boughtAt = bought ? sql`coalesce(${claims.boughtAt}, now())` : null;
  return updateOwnClaim(db, actor, itemId, { boughtAt });
}

/** The organizer opens `itemId` to chip-in, or closes it. Closing keeps whoever is already in. */
export function setChipIn(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
  open: boolean,
): Promise<OrganizerResult> {
  return updateOwnClaim(db, actor, itemId, { chipInOpen: open });
}

async function updateOwnClaim(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
  set: Partial<{ boughtAt: ReturnType<typeof sql> | null; chipInOpen: boolean }>,
): Promise<OrganizerResult> {
  const target = await claimable(db, actor, itemId);
  if (!target.ok) return target;
  const updated = await db
    .update(claims)
    .set(set)
    .where(and(eq(claims.itemId, itemId), eq(claims.claimerMemberId, actor.id)))
    .returning({ id: claims.id });
  return updated.length === 1 ? { ok: true } : { ok: false, reason: "not_claimer" };
}

/** The claim on `itemId`, share-locked for a chip-in or a leave (see the lock order above). */
async function shareLockClaim(tx: Tx, actor: AdultMember, itemId: ItemId) {
  const [claim] = await tx
    .select({
      id: claims.id,
      familyId: claims.familyId,
      ownerMemberId: claims.ownerMemberId,
      claimerMemberId: claims.claimerMemberId,
      chipInOpen: claims.chipInOpen,
    })
    .from(claims)
    .where(and(eq(claims.itemId, itemId), eq(claims.familyId, actor.familyId)))
    .for("share");
  return claim;
}

/**
 * `actor` chips in on the group gift for `itemId`. Chipping in twice, or twice at once, leaves
 * them in once.
 */
export async function chipIn(db: Db, actor: AdultMember, itemId: ItemId): Promise<ChipInResult> {
  const target = await claimable(db, actor, itemId);
  if (!target.ok) return target;
  try {
    return await db.transaction(async (tx): Promise<ChipInResult> => {
      const claim = await shareLockClaim(tx, actor, itemId);
      if (claim?.claimerMemberId === actor.id) return { ok: false, reason: "organizer" };
      if (!claim?.chipInOpen) return { ok: false, reason: "not_open" };
      await tx
        .insert(claimContributors)
        .values({
          claimId: claim.id,
          familyId: claim.familyId,
          ownerMemberId: claim.ownerMemberId,
          claimerMemberId: claim.claimerMemberId,
          memberId: actor.id,
        })
        .onConflictDoNothing();
      return { ok: true };
    });
  } catch (error) {
    // The actor left or was removed from the family mid-request (claim_contributors_member_fk).
    if (isForeignKeyViolation(error)) return { ok: false, reason: "not_found" };
    throw error;
  }
}

/** `actor` leaves the group gift for `itemId`. Only their own row goes. */
export async function leaveChipIn(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
): Promise<LeaveChipInResult> {
  const target = await claimable(db, actor, itemId);
  if (!target.ok) return target;
  return db.transaction(async (tx): Promise<LeaveChipInResult> => {
    const claim = await shareLockClaim(tx, actor, itemId);
    if (claim?.claimerMemberId === actor.id) return { ok: false, reason: "organizer" };
    if (!claim) return { ok: false, reason: "not_in" };
    const deleted = await tx
      .delete(claimContributors)
      .where(and(eq(claimContributors.claimId, claim.id), eq(claimContributors.memberId, actor.id)))
      .returning({ memberId: claimContributors.memberId });
    return deleted.length === 1 ? { ok: true } : { ok: false, reason: "not_in" };
  });
}

/** Postgres 23503, as any of our drivers report it (drizzle wraps the driver's error in `cause`). */
function isForeignKeyViolation(error: unknown): boolean {
  const pg = error instanceof Error && error.cause ? error.cause : error;
  return (pg as { code?: unknown } | null)?.code === "23503";
}
