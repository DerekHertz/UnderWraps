import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import type { FamilyId, InviteToken, MemberId } from "@/db/ids";
import { families, invites, lists, members, users } from "@/db/schema";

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

export async function familyById(db: Db, familyId: FamilyId): Promise<FamilySummary> {
  const [row] = await db
    .select({ id: families.id, name: families.name })
    .from(families)
    .where(eq(families.id, familyId));
  return row;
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

// Lock order. Create and join take the per-user lock (the user's row), then (join only) the invite
// row FOR SHARE; their member and list inserts then take FOR KEY SHARE on the family row for the
// foreign-key check. A reset locks the family row before its invite rows, the reverse order, and
// stays deadlock-free only because it takes FOR NO KEY UPDATE, which never conflicts with KEY
// SHARE. Never take FOR UPDATE on a families row in a transaction that also touches its invites.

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

/**
 * Revokes the family's current invite link (if any) and issues a new one. Locks the family row
 * first so concurrent resets queue up and the family always ends with exactly one working link.
 * A join holding the old link finishes first, then the reset revokes it (see the lock order above).
 */
export function rotateInvite(
  db: Db,
  familyId: FamilyId,
  byMemberId: MemberId,
): Promise<InviteToken> {
  return db.transaction(async (tx) => {
    await tx
      .select({ id: families.id })
      .from(families)
      .where(eq(families.id, familyId))
      .for("no key update");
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
