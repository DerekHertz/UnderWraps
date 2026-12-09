import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { MemberId } from "@/db/ids";
import { items, kidManagers, lists, members } from "@/db/schema";
import { asFamilyAdult } from "@/family/lock";

// Every read and write is scoped to `manager`: a kid id that isn't a kid this adult manages matches
// no row, so callers answer 404.

/** A trusted adult: the session's, or one the seed built; never taken from a client-sent id. */
export type KidManager = AdultMember;

export type Kid = { id: MemberId; displayName: string };

export type ManagedKid = Kid & { itemCount: number };

function kidsOf(db: Db, manager: KidManager) {
  return db
    .select({ id: kidManagers.kidMemberId })
    .from(kidManagers)
    .where(
      and(eq(kidManagers.managerMemberId, manager.id), eq(kidManagers.familyId, manager.familyId)),
    );
}

function managedKid(db: Db, manager: KidManager, kidId: MemberId) {
  return and(
    eq(members.id, kidId),
    eq(members.kind, "kid"),
    eq(members.familyId, manager.familyId),
    inArray(members.id, kidsOf(db, manager)),
  );
}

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

/** Null, with nothing added, once `manager` is no longer in the family. */
export function addKid(db: Db, manager: KidManager, displayName: string): Promise<Kid | null> {
  return asFamilyAdult(db, manager, "membership", async (tx) => {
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

export async function renameKid(
  db: Db,
  manager: KidManager,
  kidId: MemberId,
  displayName: string,
): Promise<boolean> {
  const renamed = await asFamilyAdult(db, manager, "write", (tx) =>
    tx
      .update(members)
      .set({ displayName })
      .where(managedKid(tx, manager, kidId))
      .returning({ id: members.id }),
  );
  return renamed?.length === 1;
}

/**
 * Deletes the kid with their list, wishes, claims and manager links, all or nothing. False, with
 * nothing deleted, when `kidId` is not a kid `manager` manages.
 */
export async function removeKid(db: Db, manager: KidManager, kidId: MemberId): Promise<boolean> {
  const removed = await asFamilyAdult(db, manager, "membership", (tx) =>
    tx
      .delete(members)
      .where(managedKid(tx, manager, kidId))
      .returning({ id: members.id }),
  );
  return removed?.length === 1;
}
