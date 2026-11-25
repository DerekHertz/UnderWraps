import { and, eq } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { ItemId } from "@/db/ids";
import { claims, items } from "@/db/schema";

// Claiming and unclaiming on any database handle (the app's, or a test's). The actor comes from the
// session; a client-sent item id only names the item. Results say what happened and nothing more:
// none carries a claimer, a claim id or a time, and an item the actor owns answers "own_item"
// before anything about its claim is looked at, so its owner can't learn whether it is claimed.

export type ClaimResult =
  { ok: true } | { ok: false; reason: "already_claimed" | "own_item" | "not_found" };

export type UnclaimResult =
  { ok: true } | { ok: false; reason: "not_claimer" | "own_item" | "not_found" };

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
 * `actor` is getting `itemId`. Anyone in the item's family may claim it except its owner. That
 * includes the adult who manages a kid: the kid owns their list, and parents buying for their own
 * kids is the point (#9). The `claims_item_unique` constraint is the only thing that decides a race:
 * the insert does nothing on conflict, so of any number of concurrent claims exactly one row lands
 * and every other caller gets "already_claimed", never an error.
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

/** `actor` is no longer getting `itemId`. Only the member who claimed it can take it back. */
export async function unclaimItem(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
): Promise<UnclaimResult> {
  const target = await claimable(db, actor, itemId);
  if (!target.ok) return target;
  const deleted = await db
    .delete(claims)
    .where(and(eq(claims.itemId, itemId), eq(claims.claimerMemberId, actor.id)))
    .returning({ id: claims.id });
  return deleted.length === 1 ? { ok: true } : { ok: false, reason: "not_claimer" };
}

/** Postgres 23503, as any of our drivers report it (drizzle wraps the driver's error in `cause`). */
function isForeignKeyViolation(error: unknown): boolean {
  const pg = error instanceof Error && error.cause ? error.cause : error;
  return (pg as { code?: unknown } | null)?.code === "23503";
}
