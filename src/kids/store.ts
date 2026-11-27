import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { MemberId } from "@/db/ids";
import { families, items, kidManagers, lists, members } from "@/db/schema";

// Kid profiles on any database handle (the app's, or a test's). A kid is a `members` row of kind
// "kid" (never a userId: kids don't sign in), one `kid_managers` link to the adult who manages
// them, and their own list. M1 has one manager per kid; co-managers are on the Later list (#15).
//
// Every read and write here is scoped to `manager`: a kid id from the client only names a kid, and
// one that isn't a kid this adult manages (another family's kid, someone else's kid, any adult)
// matches no row, so callers answer 404.

/** The adult acting, as the session resolved them. Never a client-sent id. */
export type KidManager = AdultMember;

export type Kid = { id: MemberId; displayName: string };

/** A kid on the "Kids I manage" screen. */
export type ManagedKid = Kid & { itemCount: number };

/** The kids `manager` manages, as a subquery of kid member ids. */
function kidsOf(db: Db, manager: KidManager) {
  return db
    .select({ id: kidManagers.kidMemberId })
    .from(kidManagers)
    .where(
      and(eq(kidManagers.managerMemberId, manager.id), eq(kidManagers.familyId, manager.familyId)),
    );
}

/** The `members` row of a kid `manager` manages, and no other row. */
function managedKid(db: Db, manager: KidManager, kidId: MemberId) {
  return and(
    eq(members.id, kidId),
    eq(members.kind, "kid"),
    eq(members.familyId, manager.familyId),
    inArray(members.id, kidsOf(db, manager)),
  );
}

/** Whether `manager` manages `kidId` (false for adults, other families and unknown ids). */
export async function managesKid(db: Db, manager: KidManager, kidId: MemberId): Promise<boolean> {
  const [link] = await db
    .select({ kid: kidManagers.kidMemberId })
    .from(kidManagers)
    .where(
      and(
        eq(kidManagers.kidMemberId, kidId),
        eq(kidManagers.managerMemberId, manager.id),
        eq(kidManagers.familyId, manager.familyId),
      ),
    );
  return link !== undefined;
}

/**
 * Adds a kid to the manager's family with the manager as their manager and an empty list, all or
 * nothing (the kid_has_manager trigger checks the link at commit).
 */
export function addKid(db: Db, manager: KidManager, displayName: string): Promise<Kid> {
  return db.transaction(async (tx) => {
    const [kid] = await tx
      .insert(members)
      .values({ familyId: manager.familyId, kind: "kid", displayName })
      .returning({ id: members.id, displayName: members.displayName });
    await tx.insert(kidManagers).values({
      familyId: manager.familyId,
      kidMemberId: kid.id,
      managerMemberId: manager.id,
    });
    await tx.insert(lists).values({ memberId: kid.id, familyId: manager.familyId });
    return kid;
  });
}

/** The kids `manager` manages with their wish counts, oldest first. */
export async function kidsManagedBy(db: Db, manager: KidManager): Promise<ManagedKid[]> {
  return db
    .select({ id: members.id, displayName: members.displayName, itemCount: count(items.id) })
    .from(members)
    .leftJoin(items, eq(items.ownerMemberId, members.id))
    .where(
      and(
        eq(members.familyId, manager.familyId),
        eq(members.kind, "kid"),
        inArray(members.id, kidsOf(db, manager)),
      ),
    )
    .groupBy(members.id)
    .orderBy(asc(members.createdAt), asc(members.id));
}

/** A kid `manager` manages, or null. */
export async function managedKidById(
  db: Db,
  manager: KidManager,
  kidId: MemberId,
): Promise<Kid | null> {
  const [kid] = await db
    .select({ id: members.id, displayName: members.displayName })
    .from(members)
    .where(managedKid(db, manager, kidId));
  return kid ?? null;
}

/** Renames a kid `manager` manages. False when `kidId` is not one. */
export async function renameKid(
  db: Db,
  manager: KidManager,
  kidId: MemberId,
  displayName: string,
): Promise<boolean> {
  const renamed = await db
    .update(members)
    .set({ displayName })
    .where(managedKid(db, manager, kidId))
    .returning({ id: members.id });
  return renamed.length === 1;
}

/**
 * Removes a kid `manager` manages, with their list, its items (and any claims on them) and their
 * manager link. It is one DELETE: the foreign-key cascades run inside that statement, so it all
 * goes or none of it does. Before it, the family row is locked (a membership change), so it never
 * lands in the middle of a draft write on the kid's list. False, with nothing deleted, when
 * `kidId` is not a kid this adult manages (an adult's id included).
 */
export function removeKid(db: Db, manager: KidManager, kidId: MemberId): Promise<boolean> {
  return db.transaction(async (tx) => {
    // A membership change: the family row first, FOR NO KEY UPDATE, so a write that holds it FOR
    // SHARE and has checked it may edit this kid's list (src/drafts/store.ts, withDraftWrite)
    // finishes before the kid goes, or starts after and finds them gone.
    await tx
      .select({ id: families.id })
      .from(families)
      .where(eq(families.id, manager.familyId))
      .for("no key update");
    const removed = await tx
      .delete(members)
      .where(managedKid(tx, manager, kidId))
      .returning({ id: members.id });
    return removed.length === 1;
  });
}
