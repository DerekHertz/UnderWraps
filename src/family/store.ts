import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import type { FamilyId, InviteToken, MemberId } from "@/db/ids";
import { families, invites, kidManagers, lists, members, users } from "@/db/schema";

// Family membership and invite links, on any database handle (the app's, or a test's).
// Callers pass a user they already authenticated; nothing here reads the request.
//
// M1 allows one family per signed-in user (#5; more is on the Later list, #15). Every write that
// adds a membership takes a per-user transaction lock first, so two tabs racing through create or
// join see each other's result instead of both acting.

/** The signed-in person, as far as membership needs to know them. */
export type FamilyUser = { id: string; name: string | null; email: string | null };

export type FamilySummary = { id: FamilyId; name: string };

/** What opening an invite means for this user. The same rule decides the page and the join. */
export type JoinDecision =
  | { status: "invalid" }
  | { status: "member"; family: FamilySummary }
  | { status: "in-other-family"; family: FamilySummary; ownFamily: FamilySummary }
  | { status: "open"; family: FamilySummary };

export function decideJoin(invited: FamilySummary | null, own: FamilySummary | null): JoinDecision {
  if (!invited) return { status: "invalid" };
  if (!own) return { status: "open", family: invited };
  if (own.id === invited.id) return { status: "member", family: invited };
  return { status: "in-other-family", family: invited, ownFamily: own };
}

/** The name a new adult member starts with: their Google name, else their email's local part. */
export function displayNameFor(user: FamilyUser): string {
  const name = user.name?.trim() || user.email?.split("@")[0]?.trim() || "Family member";
  return Array.from(name).slice(0, 80).join("");
}

/** The user's family (their oldest membership), or null if they have none yet. */
export async function familyOfUser(db: Db, userId: string): Promise<FamilySummary | null> {
  const [row] = await db
    .select({ id: families.id, name: families.name })
    .from(members)
    .innerJoin(families, eq(families.id, members.familyId))
    .where(eq(members.userId, userId))
    .orderBy(asc(members.createdAt), asc(members.id))
    .limit(1);
  return row ?? null;
}

/** The family, or null once it has been deleted. */
export async function familyById(db: Db, familyId: FamilyId): Promise<FamilySummary | null> {
  const [row] = await db
    .select({ id: families.id, name: families.name })
    .from(families)
    .where(eq(families.id, familyId));
  return row ?? null;
}

/** Whether `memberId` is a member (adult or kid) of `familyId`. */
export async function isFamilyMember(
  db: Db,
  familyId: FamilyId,
  memberId: MemberId,
): Promise<boolean> {
  const [row] = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.familyId, familyId), eq(members.id, memberId)));
  return row !== undefined;
}

/** The family's working invite token, or null (e.g. its creator has since left). */
export async function activeInviteToken(db: Db, familyId: FamilyId): Promise<InviteToken | null> {
  const [row] = await db
    .select({ token: invites.token })
    .from(invites)
    .where(and(eq(invites.familyId, familyId), isNull(invites.revokedAt)));
  return row?.token ?? null;
}

/** The family an unrevoked invite token opens, or null for a revoked or unknown token. */
export async function familyForInvite(db: Db, token: InviteToken): Promise<FamilySummary | null> {
  const [row] = await db
    .select({ id: families.id, name: families.name })
    .from(invites)
    .innerJoin(families, eq(families.id, invites.familyId))
    .where(and(eq(invites.token, token), isNull(invites.revokedAt)));
  return row ?? null;
}

export async function previewInvite(
  db: Db,
  userId: string,
  token: InviteToken,
): Promise<JoinDecision> {
  const [invited, own] = await Promise.all([familyForInvite(db, token), familyOfUser(db, userId)]);
  return decideJoin(invited, own);
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Lock order (#5, #50). The one global order for every transaction that writes family data. A
// writer may start at any step and skip steps, but never takes a lock from an earlier step after a
// later one, except in the five cases listed after the steps. Foreign-key checks count: inserting
// or updating a row's key KEY SHAREs every row it references.
// 1. The row of the one user whose membership changes (lockUser): the creator, the joiner, the
//    leaver, or the member being removed. Never more than one user row per transaction.
// 2. The family row, FOR NO KEY UPDATE (lockFamily): reset, leave, remove. Departures queue here,
//    so each one sees who is still in the family after the one before it.
// 3. The family's invite rows: reset updates them; leave locks them FOR UPDATE (lockInvites) so a
//    join already holding its invite finishes first and a later one finds the invite gone.
// 4. One adult's member row: FOR UPDATE for the adult leaving or being removed (lockMember), or
//    FOR KEY SHARE (lockActingAdult) for the adult a reset, a claim write (src/claims/store.ts) or
//    a wish add, edit or delete (withEditableList, src/items/can-edit-list.ts) acts as.
// 5. Kid member rows, in id order. FOR NO KEY UPDATE (lockKidsManagedBy) for every kid whose
//    kid_managers link the transaction may delete, before it reads or deletes any link. The
//    kid_has_manager trigger takes the same lock at commit, and deleting a kid (src/kids/store.ts)
//    locks that kid's row first, so one transaction at a time changes a kid's managers, and a
//    remove names the kid it would orphan instead of failing at commit with 23514. A co-manager
//    screen (Later, #15) must lock the kid row the same way before it adds or deletes a link.
//    FOR SHARE for the one kid whose list a wish write is on, so the manager link it checks can't
//    change before it commits.
// 6. Everything else: lists, items, claims, kid_managers links, and the rows a member's or a
//    family's DELETE cascades to.
// Claim and wish writes start at step 4: they lock the acting adult before any list, item or claim
// row, and so must #52's bought and group-gift writes. A claim insert KEY SHAREs its item and its
// claimer, and a family's cascade deletes members before items; a claim that took the item first
// could wait on the adult the cascade holds while the cascade waits on that item (40P01). A wish
// write that checked its right and then wrote unlocked could land after the removal that ended it.
// The exceptions, each deadlock-free for the reason given:
// - Join takes its invite FOR SHARE before any family lock (step 3 before 2), and its member and
//   list inserts then KEY SHARE the family row for the foreign-key check. That works only because
//   the family lock is FOR NO KEY UPDATE, which never conflicts with KEY SHARE. Never take FOR
//   UPDATE on a families row in a transaction that also touches its invites.
// - Deleting the family (the last adult leaving) takes FOR UPDATE on it anyway, but only after step
//   3, when no join can still be holding the family's key. It takes no member lock first (an
//   add-kid in flight KEY SHAREs the family row and then the adult's row, so the delete must queue
//   at the family row), and relies on the cascade's order instead: one DELETE on members takes
//   every member row before any list, item or claim, so a claim or wish write holding an adult or
//   kid row (steps 4-5) makes the cascade wait before it reaches a row that write still needs.
// - Reset (rotateInvite) KEY SHAREs the resetting adult (step 4) before it updates the invites
//   (step 3). It holds the family lock, so no leave or remove is between those steps, and a join
//   holding an invite never waits on an existing member row.
// - Handing creatorship on: leave sets created_by_member_id to the heir after locking the leaver
//   and their kids (steps 4-5), and remove records a pre-#50 family's resolved creator; each
//   update's foreign-key check KEY SHAREs a second adult. Locking that adult FOR UPDATE needs the
//   family lock this transaction holds, so nothing holding the second adult waits on it.
// - The test-only list seeder (src/lists/testSeed.ts, e2e only) inserts the adult's wishes, which
//   KEY SHAREs their list (step 6), before its kid and kid_managers inserts KEY SHARE their member
//   row (step 4). It never runs beside a leave or remove of the same adult.

/**
 * Serializes membership changes for one user until the transaction ends. A row lock, not an
 * advisory one, so it orders against the demo seed, which locks every user's row before it reads
 * (src/seed/seed.ts). NO KEY UPDATE still lets foreign-key checks (a session insert) key-share it.
 */
async function lockUser(tx: Tx, userId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
}

async function addAdult(tx: Tx, familyId: FamilyId, user: FamilyUser): Promise<MemberId> {
  const [member] = await tx
    .insert(members)
    .values({ familyId, kind: "adult", userId: user.id, displayName: displayNameFor(user) })
    .returning({ id: members.id });
  await tx.insert(lists).values({ memberId: member.id, familyId });
  return member.id;
}

/**
 * Creates the family with the user as its first member, their empty list and the family's invite
 * link, all or nothing. A user who already has a family gets that one back instead of a second
 * family, so a double-submitted form creates exactly one. `id` is for the demo seed only, which
 * gives its family a reserved id; the app always lets the database pick a random one.
 */
export function createFamilyWithOwner(
  db: Db,
  user: FamilyUser,
  name: string,
  id?: FamilyId,
): Promise<{ family: FamilySummary; created: boolean }> {
  return db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const existing = await familyOfUser(tx, user.id);
    if (existing) return { family: existing, created: false };
    const [family] = await tx
      .insert(families)
      .values({ id, name })
      .returning({ id: families.id, name: families.name });
    const ownerId = await addAdult(tx, family.id, user);
    await tx.update(families).set({ createdByMemberId: ownerId }).where(eq(families.id, family.id));
    await tx.insert(invites).values({ familyId: family.id, createdByMemberId: ownerId });
    return { family, created: true };
  });
}

/**
 * Joins the family the token opens. Running it again, or twice at once, ends in the same single
 * membership. The invite row is share-locked, so a "Reset link" that lands mid-join either waits
 * for the join or makes it see the revoked token.
 */
export function joinByInvite(db: Db, user: FamilyUser, token: InviteToken): Promise<JoinDecision> {
  return db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const [invited] = await tx
      .select({ id: families.id, name: families.name })
      .from(invites)
      .innerJoin(families, eq(families.id, invites.familyId))
      .where(and(eq(invites.token, token), isNull(invites.revokedAt)))
      .for("share", { of: invites });
    const decision = decideJoin(invited ?? null, await familyOfUser(tx, user.id));
    if (decision.status !== "open") return decision;
    await addAdult(tx, decision.family.id, user);
    return { status: "member", family: decision.family };
  });
}

async function lockFamily(tx: Tx, familyId: FamilyId) {
  const [family] = await tx
    .select({ id: families.id, name: families.name, creatorId: families.createdByMemberId })
    .from(families)
    .where(eq(families.id, familyId))
    .for("no key update");
  return family;
}

/**
 * Revokes the family's current invite link (if any) and issues a new one. Locks the family row
 * first so concurrent resets queue up and the family always ends with exactly one working link.
 * A join holding the old link finishes first, then the reset revokes it (see the lock order above).
 * Null, with nothing changed, when the family or `byMemberId`'s place in it is gone once the lock
 * is held: a leave, remove or family deletion got there first.
 */
export function rotateInvite(
  db: Db,
  familyId: FamilyId,
  byMemberId: MemberId,
): Promise<InviteToken | null> {
  return db.transaction(async (tx) => {
    if (!(await lockFamily(tx, familyId))) return null;
    // Leaving and removing queue on the family lock too, so this adult stays until the commit.
    if (!(await lockActingAdult(tx, { id: byMemberId, familyId }))) return null;
    await tx
      .update(invites)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(invites.familyId, familyId), isNull(invites.revokedAt)));
    const [invite] = await tx
      .insert(invites)
      .values({ familyId, createdByMemberId: byMemberId })
      .returning({ token: invites.token });
    return invite.token;
  });
}

// ---------------------------------------------------------------------------
// Leaving and removing (#50). Both delete one adult's member row, and the database cascades the
// rest: their list, its wishes and the claims on them, the claims they made (which frees those
// wishes), their kid_managers links and the invite links they made. Deleting a family cascades to
// everything in it. Left or removed people can come back through a current invite link.
// ---------------------------------------------------------------------------

/** A kid whose only manager is the adult leaving or being removed. */
export type BlockingKid = { id: MemberId; displayName: string };

export type LeaveResult =
  | { status: "left" }
  | { status: "family_deleted" }
  /** Other adults remain and these kids would be left with no one: remove them first. */
  | { status: "blocked"; kids: BlockingKid[] }
  /** You are the last adult: leaving deletes the family, so type its name to confirm. */
  | { status: "confirm_family_delete"; family: FamilySummary }
  | { status: "not_member" };

export type RemoveResult =
  { status: "removed" } | { status: "blocked"; kids: BlockingKid[] } | { status: "not_found" };

/** Whether `typed` names the family: the same letters, ignoring case and surrounding spaces. */
export function confirmsFamilyName(typed: string | null, familyName: string): boolean {
  const norm = (s: string) => s.normalize("NFC").trim().toLowerCase();
  return typed !== null && norm(typed) === norm(familyName);
}

/** `memberId`, as an adult of `familyId`. */
function adultIn(familyId: FamilyId, memberId: MemberId) {
  return and(eq(members.id, memberId), eq(members.familyId, familyId), eq(members.kind, "adult"));
}

/** The family's adults, longest-standing first: who inherits creatorship, in order. */
function adultsOf(db: Db, familyId: FamilyId) {
  return db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.familyId, familyId), eq(members.kind, "adult")))
    .orderBy(asc(members.createdAt), asc(members.id));
}

/** The kids `managerId` manages alone, who would have no manager once that adult is gone. */
export async function kidsOnlyManagedBy(db: Db, managerId: MemberId): Promise<BlockingKid[]> {
  const theirs = db
    .select({ kidId: kidManagers.kidMemberId })
    .from(kidManagers)
    .where(eq(kidManagers.managerMemberId, managerId));
  const sole = db
    .select({ kidId: kidManagers.kidMemberId })
    .from(kidManagers)
    .where(inArray(kidManagers.kidMemberId, theirs))
    .groupBy(kidManagers.kidMemberId)
    .having(sql`count(*) = 1`);
  return db
    .select({ id: members.id, displayName: members.displayName })
    .from(members)
    .where(and(eq(members.kind, "kid"), inArray(members.id, sole)))
    .orderBy(asc(members.createdAt), asc(members.id));
}

async function lockInvites(tx: Tx, familyId: FamilyId) {
  await tx
    .select({ id: invites.id })
    .from(invites)
    .where(eq(invites.familyId, familyId))
    .for("update");
}

/**
 * Step 4 for an adult acting (a reset, a claim, a wish write): their member row FOR KEY SHARE until
 * the transaction ends, or false when they are no longer an adult of the family. A leave or remove
 * of them (lockMember, FOR UPDATE) then waits for the action to commit, or the action waits and
 * finds them gone.
 */
export async function lockActingAdult(
  tx: Db,
  actor: { id: MemberId; familyId: FamilyId },
): Promise<boolean> {
  const [me] = await tx
    .select({ id: members.id })
    .from(members)
    .where(adultIn(actor.familyId, actor.id))
    .for("key share");
  return me !== undefined;
}

async function lockMember(tx: Tx, memberId: MemberId) {
  await tx.select({ id: members.id }).from(members).where(eq(members.id, memberId)).for("update");
}

/** Step 5 of the lock order: the kids `managerId` manages, before their links are read. */
async function lockKidsManagedBy(tx: Tx, managerId: MemberId) {
  const theirs = tx
    .select({ kidId: kidManagers.kidMemberId })
    .from(kidManagers)
    .where(eq(kidManagers.managerMemberId, managerId));
  await tx
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.kind, "kid"), inArray(members.id, theirs)))
    .orderBy(asc(members.id))
    .for("no key update");
}

/**
 * Who may remove members: the recorded creator, or, for a family created by pre-#50 code with none
 * recorded, its longest-standing adult (the rule migration 0005 backfilled with).
 */
async function creatorOf(db: Db, family: { id: FamilyId; creatorId: MemberId | null }) {
  if (family.creatorId) return family.creatorId;
  const [earliest] = await adultsOf(db, family.id).limit(1);
  return earliest?.id ?? null;
}

/**
 * What leaving would do for `memberId` right now, for the confirm sheet. Read without locks, so it
 * can be stale; leaveFamily decides again under its locks and has the last word.
 */
export async function leavePreview(
  db: Db,
  familyId: FamilyId,
  memberId: MemberId,
): Promise<{ lastAdult: boolean; blockedBy: BlockingKid[] }> {
  const adults = await adultsOf(db, familyId);
  if (adults.length <= 1) return { lastAdult: true, blockedBy: [] };
  return { lastAdult: false, blockedBy: await kidsOnlyManagedBy(db, memberId) };
}

/**
 * The user leaves their family as `memberId`, the membership their confirm sheet was rendered for.
 * "not_member", with nothing changed, unless that is still their membership once their user row
 * is locked: a sheet left open while they were removed (and perhaps rejoined, as a new member)
 * deletes nothing. With other adults there, their member row goes (see above); if they were the
 * family's creator, the longest-standing remaining adult becomes it in the same transaction.
 * Refused, with nothing changed, while they are the only manager of a kid. The last adult deletes
 * the whole family instead, and only when `confirmName` names it.
 */
export function leaveFamily(
  db: Db,
  userId: string,
  memberId: MemberId,
  confirmName: string | null,
): Promise<LeaveResult> {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    // With the user row locked, no join, leave or remove can change this user's membership.
    const [me] = await tx
      .select({ id: members.id, familyId: members.familyId })
      .from(members)
      .where(and(eq(members.id, memberId), eq(members.userId, userId), eq(members.kind, "adult")));
    if (!me) return { status: "not_member" };
    const familyId = me.familyId;
    const family = await lockFamily(tx, familyId);
    await lockInvites(tx, familyId);
    const adults = await adultsOf(tx, familyId);
    if (adults.length === 1) {
      if (!confirmsFamilyName(confirmName, family.name)) {
        return { status: "confirm_family_delete", family: { id: family.id, name: family.name } };
      }
      await tx.delete(families).where(eq(families.id, familyId));
      return { status: "family_deleted" };
    }
    await lockMember(tx, me.id);
    await lockKidsManagedBy(tx, me.id);
    const kids = await kidsOnlyManagedBy(tx, me.id);
    if (kids.length > 0) return { status: "blocked", kids };
    // Only a family made before #50 can have no creator; it gets one here, by the same rule.
    if (family.creatorId === me.id || family.creatorId === null) {
      const heir = adults.find((adult) => adult.id !== me.id)!;
      await tx
        .update(families)
        .set({ createdByMemberId: heir.id })
        .where(eq(families.id, familyId));
    }
    await tx.delete(members).where(eq(members.id, me.id));
    return { status: "left" };
  });
}

/** Whether `memberId` is `familyId`'s creator, the one adult who may remove members. */
export async function isFamilyCreator(
  db: Db,
  familyId: FamilyId,
  memberId: MemberId,
): Promise<boolean> {
  const [family] = await db
    .select({ id: families.id, creatorId: families.createdByMemberId })
    .from(families)
    .where(eq(families.id, familyId));
  return family !== undefined && (await creatorOf(db, family)) === memberId;
}

/**
 * The family's creator removes another adult, with the same deletions as their leaving. Anything
 * else is "not_found" with nothing changed: a caller who isn't (or is no longer) the creator, the
 * creator themselves (they leave instead), a kid (removed from /kids by their manager), or anyone
 * outside the family. Refused while the adult is the only manager of a kid.
 */
export function removeMember(
  db: Db,
  actor: { id: MemberId; familyId: FamilyId },
  targetId: MemberId,
): Promise<RemoveResult> {
  return db.transaction(async (tx) => {
    const adultTarget = adultIn(actor.familyId, targetId);
    const [target] = await tx.select({ userId: members.userId }).from(members).where(adultTarget);
    if (!target?.userId || targetId === actor.id) return { status: "not_found" };
    await lockUser(tx, target.userId);
    const family = await lockFamily(tx, actor.familyId);
    if (!family) return { status: "not_found" };
    const creatorId = await creatorOf(tx, family);
    if (family.creatorId === null && creatorId !== null) {
      // A family made by pre-#50 code: record who it resolved to, under the family lock.
      await tx
        .update(families)
        .set({ createdByMemberId: creatorId })
        .where(eq(families.id, family.id));
    }
    if (creatorId !== actor.id) return { status: "not_found" };
    // They may have left between the first read and the user lock.
    const [still] = await tx.select({ id: members.id }).from(members).where(adultTarget);
    if (!still) return { status: "not_found" };
    await lockMember(tx, targetId);
    await lockKidsManagedBy(tx, targetId);
    const kids = await kidsOnlyManagedBy(tx, targetId);
    if (kids.length > 0) return { status: "blocked", kids };
    await tx.delete(members).where(eq(members.id, targetId));
    return { status: "removed" };
  });
}
