import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getCurrentMember, getCurrentUser, type CurrentMember } from "@/auth/current";
import { getDb } from "@/db";
import type { FamilyId, InviteToken } from "@/db/ids";
import { timed } from "@/perf/timing";
import { inviteTokenInput } from "./input";
import {
  activeInviteToken,
  familyById,
  membershipOfUser,
  previewInvite,
  waitlistStatus,
  type FamilySummary,
  type JoinDecision,
} from "./store";

// Family reads for pages. Each one starts from the session: a family-scoped read first checks that
// the signed-in user is a member of that family and 404s otherwise, whatever id it was handed.

/**
 * `userId`'s family and member row, read once per request however many components ask (the header,
 * the page and its sections all do). Keyed by the user id the session gave, so it is never shared
 * between people; React's cache() lives for one server render and is dropped after it.
 */
export const membershipOf = cache(
  async (userId: string): Promise<{ family: FamilySummary; member: CurrentMember } | null> =>
    timed("membership", async () => membershipOfUser(await getDb(), userId)),
);

async function myMembership() {
  const user = await getCurrentUser();
  return user ? membershipOf(user.id) : null;
}

/** The signed-in user's family, or null when signed out or not in one yet. */
export async function getMyFamily(): Promise<FamilySummary | null> {
  return (await myMembership())?.family ?? null;
}

/**
 * The signed-in user's member row in their family (getCurrentMember() for getMyFamily()'s family),
 * or null when signed out or not in a family yet. No read of its own once getMyFamily() has run.
 */
export async function getMyMember(): Promise<CurrentMember | null> {
  return (await myMembership())?.member ?? null;
}

/** Whether `userId` asked to start a family past the cap and hasn't been let in yet. */
export async function isWaitlisted(userId: string): Promise<boolean> {
  return (await waitlistStatus(await getDb(), userId)) === "waiting";
}

/**
 * getCurrentMember(familyId), answered from the request's membership read when `familyId` is the
 * signed-in user's family (the same row), so the usual page costs no extra read.
 */
export async function getMyMemberIn(familyId: FamilyId): Promise<CurrentMember | null> {
  const member = await getMyMember();
  // No membership at all (or signed out): not a member of this family either.
  if (!member) return null;
  if (member.familyId === familyId) return member;
  return getCurrentMember(familyId);
}

/** Members only: the family's working invite token (null if none). */
export async function getInviteSettings(
  familyId: FamilyId,
): Promise<{ family: FamilySummary; token: InviteToken | null }> {
  if (!(await getMyMemberIn(familyId))) notFound();
  const db = await getDb();
  const [family, token] = await timed("invite", () =>
    Promise.all([familyById(db, familyId), activeInviteToken(db, familyId)]),
  );
  if (!family) notFound();
  return { family, token };
}

/**
 * What `/join/[token]` shows the signed-in user, or null when signed out. A malformed, unknown or
 * revoked token is "invalid" and carries nothing about any family.
 */
export async function getJoinDecision(rawToken: string): Promise<JoinDecision | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const token = inviteTokenInput.safeParse(rawToken);
  if (!token.success) return { status: "invalid" };
  return previewInvite(await getDb(), user.id, token.data);
}
