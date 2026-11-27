import { and, count, eq, sql } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { ClaimId, ItemId } from "@/db/ids";
import { claimContributors, claims, families, items, members } from "@/db/schema";

// Claiming, buying and chipping in, on any database handle (the app's, or a test's). The actor
// comes from the session; a client-sent item id only names the item. Results say what happened and
// nothing more: none carries a claimer, a contributor, a claim id or a time, and an item the actor
// owns answers "own_item" before anything about its claim is looked at, so its owner can't learn
// whether it is claimed, bought or a group gift.
//
// Every write but the claim itself acts on the claim the actor's page showed (a SeenClaim: its id
// and its item), never on "whatever claim the item has now". A page left open while the gift was
// unclaimed and claimed again names a claim that is gone, so a stale Bought, chip-in or unclaim
// answers "not_found" instead of landing on the replacement. So does a write whose actor no longer
// holds the role it needs on that claim: organizer for bought, chip-in switches and unclaim,
// contributor for a leave, anyone but the organizer for a chip-in.
//
// Who may do what (#9, #52). The claimer is the gift's organizer. Only they mark it bought (or not),
// open or close it to chip-in, and unclaim it. Anyone else in the item's family but its owner may
// chip in while it is open, and leave again; the organizer can't leave their own group, they
// unclaim. That includes the adult who manages a kid: the kid owns their list, and parents buying
// for their own kids is the point, so a manager may claim, organize or chip in on their kid's wish.
//
// Locks. Every write here is one transaction that takes the family row FOR SHARE first
// (withFamilyWrite), rechecks under it that the actor is still an adult in the family, and only
// then reads the item and locks exactly one claim row, then that claim's contributor rows:
// - chip in and leave take the claim row FOR SHARE, so any number of them run side by side;
// - unclaim takes it FOR UPDATE, and marking bought or opening/closing chip-in update it, so each
//   waits for the chip-ins and leaves in flight and they wait for it. A chip-in that waited re-reads
//   the row, and finds it closed or gone.
// The family row is the one serialization point against membership changes (#50): a leave, a
// removal or the last adult deleting the family locks it FOR NO KEY UPDATE or stronger, which
// conflicts with FOR SHARE. So a claim write either finishes before a departure starts, or waits
// for it and then finds the actor (or the item) gone: "not_found". Claim writes don't conflict
// with each other at the family row; they meet only at the claim row.

export type ClaimResult =
  { ok: true } | { ok: false; reason: "already_claimed" | "own_item" | "not_found" };

/**
 * "confirm": the gift is bought or others chipped in, so unclaiming needs a second, confirmed
 * request. It says why, and only to the organizer.
 */
export type UnclaimResult =
  | { ok: true }
  | { ok: false; reason: "own_item" | "not_found" }
  | { ok: false; reason: "confirm"; bought: boolean; contributors: number };

/** Marking bought and opening or closing chip-in: the organizer's own switches. */
export type OrganizerResult = { ok: true } | { ok: false; reason: "own_item" | "not_found" };

/** "not_open": the organizer isn't taking chip-ins (any more). */
export type ChipInResult =
  { ok: true } | { ok: false; reason: "not_open" | "own_item" | "not_found" };

export type LeaveChipInResult = { ok: true } | { ok: false; reason: "own_item" | "not_found" };

/** The claim a page showed the actor: its id, and the item it was on. */
export type SeenClaim = { itemId: ItemId; claimId: ClaimId };

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

type Target =
  | { ok: true; item: { ownerMemberId: AdultMember["id"] } }
  | { ok: false; reason: "own_item" | "not_found" };

/**
 * Runs `fn` in one transaction holding the actor's family row FOR SHARE, once the actor is
 * rechecked under that lock: still an adult member of the family. Null when they aren't (or the
 * family is gone). The single entry point for claim writes; #50's family-write helper can take its
 * place without changing the callers.
 */
function withFamilyWrite<R>(
  db: Db,
  actor: AdultMember,
  fn: (tx: Tx) => Promise<R>,
): Promise<R | null> {
  return db.transaction(async (tx) => {
    const [family] = await tx
      .select({ id: families.id })
      .from(families)
      .where(eq(families.id, actor.familyId))
      .for("share");
    if (!family) return null;
    const [me] = await tx
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.id, actor.id),
          eq(members.familyId, actor.familyId),
          eq(members.kind, "adult"),
        ),
      );
    if (!me) return null;
    return fn(tx);
  });
}

/**
 * The item, if it is in the actor's family and isn't theirs. An item on another family's list is
 * "not_found", the same as one that doesn't exist.
 */
async function claimable(tx: Tx, actor: AdultMember, itemId: ItemId): Promise<Target> {
  const [item] = await tx
    .select({ ownerMemberId: items.ownerMemberId })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.familyId, actor.familyId)));
  if (!item) return { ok: false, reason: "not_found" };
  if (item.ownerMemberId === actor.id) return { ok: false, reason: "own_item" };
  return { ok: true, item };
}

type Refusal = Exclude<Target, { ok: true }>;

/**
 * A claim write: under withFamilyWrite, checks the item is one the actor may act on, then runs
 * `write`. A write that loses a race with a deletion (of the item, or of the actor's membership)
 * is "not_found".
 */
async function claimWrite<R>(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
  write: (tx: Tx, item: { ownerMemberId: AdultMember["id"] }) => Promise<R>,
): Promise<R | Refusal> {
  try {
    const result = await withFamilyWrite(db, actor, async (tx): Promise<R | Refusal> => {
      const target = await claimable(tx, actor, itemId);
      if (!target.ok) return target;
      return write(tx, target.item);
    });
    return result ?? { ok: false, reason: "not_found" };
  } catch (error) {
    if (isForeignKeyViolation(error)) return { ok: false, reason: "not_found" };
    throw error;
  }
}

/**
 * `actor` is getting `itemId`. Anyone in the item's family may claim it except its owner. The
 * `claims_item_unique` constraint is the only thing that decides a race: the insert does nothing on
 * conflict, so of any number of concurrent claims exactly one row lands and every other caller gets
 * "already_claimed", never an error.
 */
export function claimItem(db: Db, actor: AdultMember, itemId: ItemId): Promise<ClaimResult> {
  return claimWrite(db, actor, itemId, async (tx, item): Promise<ClaimResult> => {
    const inserted = await tx
      .insert(claims)
      .values({
        itemId,
        ownerMemberId: item.ownerMemberId,
        familyId: actor.familyId,
        claimerMemberId: actor.id,
      })
      .onConflictDoNothing({ target: claims.itemId })
      .returning({ id: claims.id });
    return inserted.length === 1 ? { ok: true } : { ok: false, reason: "already_claimed" };
  });
}

/**
 * The seen claim, if it is still the claim on its item in the actor's family, locked `mode`: FOR
 * UPDATE for an unclaim, FOR SHARE for a chip-in or a leave (see the lock order above).
 */
async function lockSeen(tx: Tx, actor: AdultMember, seen: SeenClaim, mode: "update" | "share") {
  const [claim] = await tx
    .select({
      id: claims.id,
      familyId: claims.familyId,
      ownerMemberId: claims.ownerMemberId,
      claimerMemberId: claims.claimerMemberId,
      chipInOpen: claims.chipInOpen,
      boughtAt: claims.boughtAt,
    })
    .from(claims)
    .where(
      and(
        eq(claims.id, seen.claimId),
        eq(claims.itemId, seen.itemId),
        eq(claims.familyId, actor.familyId),
      ),
    )
    .for(mode);
  return claim;
}

/**
 * `actor` is no longer getting the seen claim's gift. Only its organizer can take it back. A bought
 * gift, or one others chipped in on, asks first ("confirm") and goes only when `confirmed`; its
 * contributors go with it.
 */
export function unclaimItem(
  db: Db,
  actor: AdultMember,
  seen: SeenClaim,
  { confirmed = false }: { confirmed?: boolean } = {},
): Promise<UnclaimResult> {
  return claimWrite(db, actor, seen.itemId, async (tx): Promise<UnclaimResult> => {
    const claim = await lockSeen(tx, actor, seen, "update");
    if (claim?.claimerMemberId !== actor.id) return { ok: false, reason: "not_found" };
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

/** The organizer marks the seen claim's gift bought, or not bought after all. */
export function setBought(
  db: Db,
  actor: AdultMember,
  seen: SeenClaim,
  bought: boolean,
): Promise<OrganizerResult> {
  // Marking it bought again keeps the first time; marking it not bought clears it.
  const boughtAt = bought ? sql`coalesce(${claims.boughtAt}, now())` : null;
  return updateOwnClaim(db, actor, seen, { boughtAt });
}

/** The organizer opens the seen claim's gift to chip-in, or closes it. Closing keeps who's in. */
export function setChipIn(
  db: Db,
  actor: AdultMember,
  seen: SeenClaim,
  open: boolean,
): Promise<OrganizerResult> {
  return updateOwnClaim(db, actor, seen, { chipInOpen: open });
}

function updateOwnClaim(
  db: Db,
  actor: AdultMember,
  seen: SeenClaim,
  set: Partial<{ boughtAt: ReturnType<typeof sql> | null; chipInOpen: boolean }>,
): Promise<OrganizerResult> {
  return claimWrite(db, actor, seen.itemId, async (tx): Promise<OrganizerResult> => {
    const updated = await tx
      .update(claims)
      .set(set)
      .where(
        and(
          eq(claims.id, seen.claimId),
          eq(claims.itemId, seen.itemId),
          eq(claims.claimerMemberId, actor.id),
        ),
      )
      .returning({ id: claims.id });
    return updated.length === 1 ? { ok: true } : { ok: false, reason: "not_found" };
  });
}

/**
 * `actor` chips in on the seen group gift. Chipping in twice, or twice at once, leaves them in
 * once. The organizer can't chip in on their own claim.
 */
export function chipIn(db: Db, actor: AdultMember, seen: SeenClaim): Promise<ChipInResult> {
  return claimWrite(db, actor, seen.itemId, async (tx): Promise<ChipInResult> => {
    const claim = await lockSeen(tx, actor, seen, "share");
    if (!claim || claim.claimerMemberId === actor.id) return { ok: false, reason: "not_found" };
    if (!claim.chipInOpen) return { ok: false, reason: "not_open" };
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
}

/** `actor` leaves the seen group gift, if they're in it. Only their own row goes. */
export function leaveChipIn(
  db: Db,
  actor: AdultMember,
  seen: SeenClaim,
): Promise<LeaveChipInResult> {
  return claimWrite(db, actor, seen.itemId, async (tx): Promise<LeaveChipInResult> => {
    const claim = await lockSeen(tx, actor, seen, "share");
    if (!claim) return { ok: false, reason: "not_found" };
    const deleted = await tx
      .delete(claimContributors)
      .where(and(eq(claimContributors.claimId, claim.id), eq(claimContributors.memberId, actor.id)))
      .returning({ memberId: claimContributors.memberId });
    return deleted.length === 1 ? { ok: true } : { ok: false, reason: "not_found" };
  });
}

/** Postgres 23503, as any of our drivers report it (drizzle wraps the driver's error in `cause`). */
function isForeignKeyViolation(error: unknown): boolean {
  const pg = error instanceof Error && error.cause ? error.cause : error;
  return (pg as { code?: unknown } | null)?.code === "23503";
}
