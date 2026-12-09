import { and, asc, eq, inArray, isNull, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import { isTransactionConflict } from "@/db/errors";
import type { FamilyId, InviteToken, MemberId } from "@/db/ids";
import { families, invites, kidManagers, lists, members, waitlistEntries } from "@/db/schema";
import { FAMILY_CAP, FAMILY_CAP_LOCK } from "./cap";
import { asFamilyAdult, isAdultOf, lockFamily, lockUser, withFamilyWrite } from "./lock";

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

/**
 * The user's family and their member row in it, in one read: familyOfUser() and that family's
 * member row for the user, which is the same row (one membership per family and user).
 */
export async function membershipOfUser(
  db: Db,
  userId: string,
): Promise<{ family: FamilySummary; member: typeof members.$inferSelect } | null> {
  const [row] = await db
    .select({ family: { id: families.id, name: families.name }, member: members })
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

/**
 * membershipOfUser(), plus whether `memberId` is in that same family, in one read. The member is
 * only looked for inside the user's own family (the join is scoped by it), so a user with no
 * membership gets null whatever `memberId` names, and nothing about other families is read.
 */
export async function membershipOfUserWith(
  db: Db,
  userId: string,
  memberId: MemberId,
): Promise<{
  family: FamilySummary;
  member: typeof members.$inferSelect;
  memberInFamily: boolean;
} | null> {
  const target = alias(members, "target");
  const [row] = await db
    .select({
      family: { id: families.id, name: families.name },
      member: members,
      targetId: target.id,
    })
    .from(members)
    .innerJoin(families, eq(families.id, members.familyId))
    .leftJoin(target, and(eq(target.familyId, members.familyId), eq(target.id, memberId)))
    .where(eq(members.userId, userId))
    .orderBy(asc(members.createdAt), asc(members.id))
    .limit(1);
  if (!row) return null;
  return { family: row.family, member: row.member, memberInFamily: row.targetId !== null };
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

// Every write here locks the family row first (./lock.ts): "membership" for joins, leaves, removals
// and invite links, and "delete" for deleting the family. create and join lock the user row
// before it, and create takes the cap lock between the two.

async function addAdult(tx: Db, familyId: FamilyId, user: FamilyUser): Promise<MemberId> {
  const [member] = await tx
    .insert(members)
    .values({ familyId, kind: "adult", userId: user.id, displayName: displayNameFor(user) })
    .returning({ id: members.id });
  await tx.insert(lists).values({ memberId: member.id, familyId });
  return member.id;
}

export type CreateFamilyResult =
  /** `created` is false when the user already had this family, which they get back. */
  | { status: "admitted"; family: FamilySummary; created: boolean }
  /** The cap is full and the user isn't approved: they are on the waitlist, and nothing else changed. */
  | { status: "waitlisted" };

export type CreateFamilyOptions = {
  /** How many families may exist before new ones wait (./cap.ts). */
  cap?: number;
  /** For the demo seed only, which gives its family a reserved id; the app lets the database pick. */
  id?: FamilyId;
};

/**
 * Creates the family with the user as its first member, their empty list and the family's invite
 * link, all or nothing. A user who already has a family gets that one back instead of a second
 * family, so a double-submitted form creates exactly one.
 *
 * Only while fewer than `cap` families exist, or for a user whose waitlist entry is approved;
 * anyone else gets a waitlist entry (one per user) instead. A create that admits the user removes
 * their entry in the same transaction, so an approval lets in one family only. The count and the
 * insert happen under one advisory lock (FAMILY_CAP_LOCK), so concurrent creates are admitted one
 * at a time and never past the cap: READ COMMITTED, set here rather than left to the database's
 * default, gives each statement a snapshot taken after the lock was granted, which includes every
 * family the previous holder committed. A single INSERT ... SELECT ... WHERE count < cap would not
 * do: two of them can count the same snapshot and both insert.
 */
export function createFamilyWithOwner(
  db: Db,
  user: FamilyUser,
  name: string,
  { cap = FAMILY_CAP, id }: CreateFamilyOptions = {},
): Promise<CreateFamilyResult> {
  return db.transaction(
    async (tx): Promise<CreateFamilyResult> => {
      await lockUser(tx, user.id);
      const existing = await familyOfUser(tx, user.id);
      if (existing) return { status: "admitted", family: existing, created: false };
      await tx.execute(sql`select pg_advisory_xact_lock(${FAMILY_CAP_LOCK}::bigint)`);
      if (!(await mayCreateFamily(tx, user.id, cap))) {
        await tx.insert(waitlistEntries).values({ userId: user.id }).onConflictDoNothing();
        return { status: "waitlisted" };
      }
      const [family] = await tx
        .insert(families)
        .values({ id, name })
        .returning({ id: families.id, name: families.name });
      // Nobody else can see the family yet; the lock is for the rule (./lock.ts).
      await lockFamily(tx, family.id, "membership");
      const ownerId = await addAdult(tx, family.id, user);
      await tx
        .update(families)
        .set({ createdByMemberId: ownerId })
        .where(eq(families.id, family.id));
      await tx.insert(invites).values({ familyId: family.id, createdByMemberId: ownerId });
      await leaveWaitlist(tx, user.id);
      return { status: "admitted", family, created: true };
    },
    { isolationLevel: "read committed" },
  );
}

/**
 * Removes the user's waitlist entry, approved or not, once they are in a family or have just lost
 * their membership. The second is for an entry the previous release left behind when it let them
 * in (mid-deploy, or after a rollback): kept, its approval would admit them again past a full cap.
 */
async function leaveWaitlist(tx: Db, userId: string) {
  await tx.delete(waitlistEntries).where(eq(waitlistEntries.userId, userId));
}

async function mayCreateFamily(tx: Db, userId: string, cap: number): Promise<boolean> {
  if ((await waitlistStatus(tx, userId)) === "approved") return true;
  const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(families);
  return count < cap;
}

/** Where the user stands on the waitlist: never on it, waiting, or let in past the cap. */
export type WaitlistStatus = "none" | "waiting" | "approved";

export async function waitlistStatus(db: Db, userId: string): Promise<WaitlistStatus> {
  const [entry] = await db
    .select({ approvedAt: waitlistEntries.approvedAt })
    .from(waitlistEntries)
    .where(eq(waitlistEntries.userId, userId));
  if (!entry) return "none";
  return entry.approvedAt ? "approved" : "waiting";
}

/**
 * Joins the family the token opens. Running it again, or twice at once, ends in the same single
 * membership. The token is read again under the family lock, which every change to the family's
 * invites holds too, so a "Reset link" or a deletion that lands mid-join either waits for the join
 * or makes it see the token revoked. A joiner who was on the waitlist comes off it.
 */
export function joinByInvite(db: Db, user: FamilyUser, token: InviteToken): Promise<JoinDecision> {
  return db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    const seen = await familyForInvite(tx, token);
    const locked = seen && (await lockFamily(tx, seen.id, "membership"));
    const invited = locked ? await familyForInvite(tx, token) : null;
    const decision = decideJoin(invited, await familyOfUser(tx, user.id));
    if (decision.status !== "open") return decision;
    await addAdult(tx, decision.family.id, user);
    await leaveWaitlist(tx, user.id);
    return { status: "member", family: decision.family };
  });
}

/**
 * Revokes the family's current invite link (if any) and issues a new one, as `byMemberId`. Under
 * the family's membership lock, so concurrent resets queue up and the family always ends with
 * exactly one working link. Null, with nothing changed, when the family or `byMemberId`'s place in
 * it is gone once the lock is held: a leave, remove or family deletion got there first.
 */
export function rotateInvite(
  db: Db,
  familyId: FamilyId,
  byMemberId: MemberId,
): Promise<InviteToken | null> {
  const actor = { id: byMemberId, familyId, kind: "adult" } as const;
  return asFamilyAdult(db, actor, "membership", async (tx) => {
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

// Leaving and removing (#50). Both delete one adult's member row, and the database cascades the
// rest: their list, its wishes and the claims on them, the claims they made (which frees those
// wishes), their kid_managers links and the invite links they made. Deleting a family cascades to
// everything in it. Left or removed people can come back through a current invite link. Whoever
// loses their membership (the adult leaving or removed, or the last adult deleting the family)
// also loses their waitlist entry, in the same transaction (leaveWaitlist).

/** A kid whose only manager is the adult leaving or being removed. */
export type BlockingKid = { id: MemberId; displayName: string };

export type LeaveResult =
  | { status: "left" }
  | { status: "family_deleted" }
  /** Other adults remain and these kids would be left with no one: remove them first. */
  | { status: "blocked"; kids: BlockingKid[] }
  /** You are the last adult: leaving deletes the family, so type its name to confirm. */
  | { status: "confirm_family_delete"; family: FamilySummary }
  | { status: "not_member" }
  | RetryResult;

/**
 * Nothing changed: a request still on the previous release (mid-deploy) got in the way, and the
 * database aborted the transaction as a deadlock. Look at the family again and decide again.
 */
export type RetryResult = { status: "retry" };

export type RemoveResult =
  | { status: "removed" }
  | { status: "blocked"; kids: BlockingKid[] }
  | { status: "not_found" }
  | RetryResult;

/** `transaction`'s result, or "retry" when the database aborted it as a deadlock (see errors.ts). */
async function orRetry<T>(transaction: Promise<T>): Promise<T | RetryResult> {
  try {
    return await transaction;
  } catch (error) {
    if (isTransactionConflict(error)) return { status: "retry" };
    throw error;
  }
}

/** Whether `typed` names the family: the same letters, ignoring case and surrounding spaces. */
export function confirmsFamilyName(typed: string | null, familyName: string): boolean {
  const norm = (s: string) => s.normalize("NFC").trim().toLowerCase();
  return typed !== null && norm(typed) === norm(familyName);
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

/**
 * Who may remove members: the recorded creator, or, for a family created by pre-#50 code with none
 * recorded, its longest-standing adult (the rule migration 0007 backfills with).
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
 * "not_member", with nothing changed, unless that is still their membership once the family is
 * locked: a sheet left open while they were removed (and perhaps rejoined, as a new member)
 * deletes nothing. With other adults there, their member row goes (see above); if they were the
 * family's creator, the longest-standing remaining adult becomes it in the same transaction.
 * Refused, with nothing changed, while they are the only manager of a kid. The last adult deletes
 * the whole family instead, and only when `confirmName` names it. A name sent once another adult
 * is there (a stale sheet, or a join that landed meanwhile) is a plain leave, as if they had
 * joined first.
 *
 * "retry", with nothing changed, when the database aborts the transaction as a deadlock. Requests
 * on this release never deadlock here; one still on the previous release, mid-deploy, can.
 */
export function leaveFamily(
  db: Db,
  userId: string,
  memberId: MemberId,
  confirmName: string | null,
): Promise<LeaveResult> {
  const leave = db.transaction(async (tx): Promise<LeaveResult> => {
    const membership = () =>
      tx
        .select({ id: members.id, familyId: members.familyId })
        .from(members)
        .where(
          and(eq(members.id, memberId), eq(members.userId, userId), eq(members.kind, "adult")),
        );
    const [seen] = await membership();
    if (!seen) return { status: "not_member" };
    const family = await lockFamily(tx, seen.familyId, "membership");
    // Under the lock nobody else on this release changes who is in the family, so this read holds
    // to the commit (the previous release can still add an adult: see deleteFamilyIfAlone).
    const [me] = family ? await membership() : [];
    if (!family || !me) return { status: "not_member" };
    let adults = await adultsOf(tx, family.id);
    if (adults.length === 1) {
      if (!confirmsFamilyName(confirmName, family.name)) {
        return { status: "confirm_family_delete", family: { id: family.id, name: family.name } };
      }
      if (await deleteFamilyIfAlone(tx, family.id, me.id)) {
        await leaveWaitlist(tx, userId);
        return { status: "family_deleted" };
      }
      // A join on the previous release committed while we waited: leave the way we would have if
      // it had come first. The FOR UPDATE now held keeps anyone else from joining until we commit.
      adults = await adultsOf(tx, family.id);
    }
    const kids = await kidsOnlyManagedBy(tx, me.id);
    if (kids.length > 0) return { status: "blocked", kids };
    // Only a family made before #50 can have no creator; it gets one here, by the same rule.
    if (family.creatorId === me.id || family.creatorId === null) {
      const heir = adults.find((adult) => adult.id !== me.id)!;
      await tx
        .update(families)
        .set({ createdByMemberId: heir.id })
        .where(eq(families.id, family.id));
    }
    await tx.delete(members).where(eq(members.id, me.id));
    await leaveWaitlist(tx, userId);
    return { status: "left" };
  });
  return orRetry(leave);
}

/**
 * Deletes the family `lastAdult` found themselves alone in under the membership lock, and says
 * whether it did: not if another adult is there by now. One can be, during a deploy: the previous
 * release's join inserts its member under only FOR KEY SHARE on the family row, which the
 * membership lock admits, so the count can miss a join that commits before this one. FOR UPDATE
 * shuts out every insert into the family (each one key-shares the family row), and the DELETE
 * checks again in its own statement, so its snapshot is taken after that lock is held.
 */
async function deleteFamilyIfAlone(
  tx: Db,
  familyId: FamilyId,
  lastAdult: MemberId,
): Promise<boolean> {
  await lockFamily(tx, familyId, "delete");
  const otherAdult = tx
    .select({ id: members.id })
    .from(members)
    .where(
      and(eq(members.familyId, familyId), eq(members.kind, "adult"), ne(members.id, lastAdult)),
    );
  const deleted = await tx
    .delete(families)
    .where(and(eq(families.id, familyId), notExists(otherAdult)))
    .returning({ id: families.id });
  return deleted.length > 0;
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
export async function removeMember(
  db: Db,
  actor: { id: MemberId; familyId: FamilyId },
  targetId: MemberId,
): Promise<RemoveResult> {
  const remove = withFamilyWrite(db, actor.familyId, "membership", async (tx, family) => {
    const creatorId = await creatorOf(tx, family);
    if (family.creatorId === null && creatorId !== null) {
      // A family made by pre-#50 code: record who it resolved to, under the family lock.
      await tx
        .update(families)
        .set({ createdByMemberId: creatorId })
        .where(eq(families.id, family.id));
    }
    if (creatorId !== actor.id || targetId === actor.id) return { status: "not_found" } as const;
    if (!(await isAdultOf(tx, family.id, targetId))) return { status: "not_found" } as const;
    const kids = await kidsOnlyManagedBy(tx, targetId);
    if (kids.length > 0) return { status: "blocked", kids } as const;
    const [removed] = await tx
      .delete(members)
      .where(eq(members.id, targetId))
      .returning({ userId: members.userId });
    // An adult (isAdultOf above), so they have a user.
    await leaveWaitlist(tx, removed.userId!);
    return { status: "removed" } as const;
  });
  return (await orRetry(remove)) ?? { status: "not_found" };
}
