import { and, eq, sql } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { FamilyId, MemberId } from "@/db/ids";
import { families, members, users } from "@/db/schema";

// The family row is the one serialization point for everything inside a family (#50).
//
// Every transaction that writes a family's rows (members, kid_managers, lists, items, claims,
// claim_contributors, wish_drafts, off_list_gifts, invites, the family itself) first locks that
// family's row through lockFamily or withFamilyWrite, then rechecks with plain reads whatever it is
// acting on, then writes. The only other explicit locks, each one row taken after the family row
// by an ordinary write, are claim writes' claim rows (src/claims/store.ts), draft writes' list row
// (src/drafts/store.ts) and the link details backfill's wish row (src/links/backfill.ts). The mode
// says what kind of write it is:
//
// - "write" (FOR SHARE): ordinary writes that never add or remove a member or a manager link:
//   claim, unclaim, bought, chip-in open/close/join/leave (#52), wish add/edit/delete (Top wish
//   included), draft import, lookup, approve and discard (#59), recording, editing and deleting a
//   gift bought off someone's list (DER-90, src/off-list/store.ts), renaming a kid or yourself.
//   Ordinary writes share the lock, so they never wait on each other here; claim writes on the
//   same gift meet at its claim row, draft writes on the same list at its list row.
// - "membership" (FOR NO KEY UPDATE): anything that inserts or deletes members or kid_managers
//   links, or touches invites: join, leave, remove, creator handoff, adding or removing a kid,
//   co-manager changes, resetting the invite link. Conflicts with "write" and with itself, so a
//   membership change runs alone in its family: no ordinary write is between its check and its
//   commit, and the cascades its deletes run meet no other transaction's row locks.
// - "delete" (FOR UPDATE): deleting the family row (the last adult leaving), taken after
//   "membership". It also shuts out inserts, which only key-share the family row, so a request
//   still on the previous release (mid-deploy, without these locks) can't add a member after the
//   delete has rechecked that nobody else is there (leaveFamily in ./store.ts).
//
// Authorization read under any of these is stable until commit: who is in the family, who manages
// which kid, and which invite is live change only under "membership". FOR KEY SHARE would not do
// for "write": it doesn't conflict with FOR NO KEY UPDATE, and every insert already takes it on the
// family row for its foreign-key check.
//
// The only locks before the family row are the user row (lockUser), only in create and join, which
// must see the user's other memberships across families (one family per user, #5), and then, in
// create only, the cap's advisory lock (FAMILY_CAP_LOCK in ./cap.ts), held while it counts families
// and inserts the new one. The order is always user row, cap lock, family row. Nothing locks a user
// row after the cap lock or a family row, and nothing takes the cap lock after a family row; join
// never takes it, because joining is never capped.
//
// A user's waitlist entry (src/family/waitlist.ts) is not a family row and comes last: create and
// join delete it once the user is in, and leave, remove and the family's deletion delete the entry
// of whoever loses their membership, each after its family row (and create's after the cap lock).
// Approving updates it under no other lock, and nothing takes any lock after it.
//
// lockFamily also records the mode it holds in the transaction-local setting app.family_lock, so a
// test can install a trigger that rejects any family write made without it (src/db/test-family-lock.ts).

export type FamilyLockMode = "write" | "membership" | "delete";

const ROW_LOCK = { write: "share", membership: "no key update", delete: "update" } as const;
const RANK = { write: 1, membership: 2, delete: 3 } as const;

export type LockedFamily = { id: FamilyId; name: string; creatorId: MemberId | null };

/**
 * Locks `familyId`'s row in `mode` until the transaction ends, or null when the family is gone.
 * Call it before reading anything you will act on, and before any other write in the family.
 */
export async function lockFamily(
  tx: Db,
  familyId: FamilyId,
  mode: FamilyLockMode,
): Promise<LockedFamily | null> {
  const held = `${RANK[mode]}:${mode}:${familyId}`;
  const [family] = await tx
    .select({
      id: families.id,
      name: families.name,
      creatorId: families.createdByMemberId,
      // Never lowers what the transaction already holds (a "membership" writer that also runs an
      // ordinary write keeps "membership").
      held: sql<string>`set_config('app.family_lock', greatest(current_setting('app.family_lock', true), ${held}), true)`,
    })
    .from(families)
    .where(eq(families.id, familyId))
    .for(ROW_LOCK[mode]);
  return family ? { id: family.id, name: family.name, creatorId: family.creatorId } : null;
}

/**
 * Runs `write` in one transaction that holds `familyId`'s row in `mode`, and returns its result.
 * Null, with nothing written, when the family is gone.
 */
export function withFamilyWrite<T>(
  db: Db,
  familyId: FamilyId,
  mode: Exclude<FamilyLockMode, "delete">,
  write: (tx: Db, family: LockedFamily) => Promise<T>,
): Promise<T | null> {
  return db.transaction(async (tx) => {
    const family = await lockFamily(tx, familyId, mode);
    return family ? write(tx, family) : null;
  });
}

/**
 * withFamilyWrite for an adult acting in their own family: null, with nothing written, unless
 * `actor` is still an adult of it once the lock is held (a leave or remove of them, or the
 * family's deletion, committed first).
 */
export function asFamilyAdult<T>(
  db: Db,
  actor: AdultMember,
  mode: Exclude<FamilyLockMode, "delete">,
  write: (tx: Db, family: LockedFamily) => Promise<T>,
): Promise<T | null> {
  return withFamilyWrite(db, actor.familyId, mode, async (tx, family) =>
    (await isAdultOf(tx, actor.familyId, actor.id)) ? write(tx, family) : null,
  );
}

export async function isAdultOf(db: Db, familyId: FamilyId, memberId: MemberId) {
  const [row] = await db
    .select({ id: members.id })
    .from(members)
    .where(
      and(eq(members.id, memberId), eq(members.familyId, familyId), eq(members.kind, "adult")),
    );
  return row !== undefined;
}

/**
 * Serializes membership changes for one user, across families, until the transaction ends: create
 * and join take it before any family lock. A row lock, not an advisory one, so it orders against
 * the demo seed, which locks every user's row before it reads (src/seed/seed.ts). NO KEY UPDATE
 * still lets foreign-key checks (a session insert) key-share it.
 */
export async function lockUser(tx: Db, userId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
}
