import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { members, users, waitlistEntries } from "@/db/schema";

// The waitlist as `pnpm waitlist` (src/family/waitlist-cli.ts) sees it. Entries are written only by
// createFamilyWithOwner (./store.ts), and removed there or by joinByInvite once their user is in a
// family, or by a leave, a removal or the family's deletion once they are out of it again; this
// reads them and approves them.

export type WaitlistRow = {
  email: string | null;
  name: string | null;
  createdAt: Date;
  approvedAt: Date | null;
  /**
   * In a family by now, with the entry still there: only the previous release (mid-deploy, or
   * after a rollback) creates or joins one without removing the entry.
   */
  inFamily: boolean;
};

/** Every entry, oldest first. */
export async function listWaitlist(db: Db): Promise<WaitlistRow[]> {
  return db
    .select({
      email: users.email,
      name: users.name,
      createdAt: waitlistEntries.createdAt,
      approvedAt: waitlistEntries.approvedAt,
      inFamily: sql<boolean>`exists (select 1 from ${members} where ${members.userId} = ${users.id})`,
    })
    .from(waitlistEntries)
    .innerJoin(users, eq(users.id, waitlistEntries.userId))
    .orderBy(asc(waitlistEntries.createdAt), asc(waitlistEntries.userId));
}

export type ApproveResult =
  | "approved"
  | "already-approved"
  /** The user exists but never asked to start a family past the cap. */
  | "not-waitlisted"
  | "no-user"
  /** More than one user has this address, ignoring case: approve none. */
  | "ambiguous";

/**
 * Lets the waitlisted user with this email (ignoring case) create a family whatever the count. Only
 * an existing entry is approved; anyone else is refused with nothing written.
 */
export function approveWaitlisted(db: Db, email: string): Promise<ApproveResult> {
  return db.transaction(async (tx) => {
    const found = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email.trim()})`)
      .limit(2);
    if (found.length === 0) return "no-user";
    if (found.length > 1) return "ambiguous";
    const userId = found[0].id;
    const approved = await tx
      .update(waitlistEntries)
      .set({ approvedAt: sql`now()` })
      .where(and(eq(waitlistEntries.userId, userId), isNull(waitlistEntries.approvedAt)))
      .returning({ userId: waitlistEntries.userId });
    if (approved.length > 0) return "approved";
    const [entry] = await tx
      .select({ userId: waitlistEntries.userId })
      .from(waitlistEntries)
      .where(eq(waitlistEntries.userId, userId));
    return entry ? "already-approved" : "not-waitlisted";
  });
}
