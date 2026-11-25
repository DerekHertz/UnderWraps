import "server-only";
import { notFound } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { getDb } from "@/db";
import type { FamilyId, InviteToken, MemberId } from "@/db/ids";
import { inviteTokenInput } from "./input";
import {
  activeInviteToken,
  familyById,
  familyOfUser,
  membersOf,
  previewInvite,
  type FamilyMember,
  type FamilySummary,
  type JoinDecision,
} from "./store";

// Family reads for pages. Each one starts from the session: a family-scoped read first checks that
// the signed-in user is a member of that family and 404s otherwise, whatever id it was handed.

/** The signed-in user's family, or null when signed out or not in one yet. */
export async function getMyFamily(): Promise<FamilySummary | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return familyOfUser(await getDb(), user.id);
}

/** Members only: the family and who is in it. */
export async function getFamilyHome(
  familyId: FamilyId,
): Promise<{ family: FamilySummary; viewerId: MemberId; members: FamilyMember[] }> {
  const viewer = await getCurrentMember(familyId);
  if (!viewer) notFound();
  const db = await getDb();
  const [family, members] = await Promise.all([familyById(db, familyId), membersOf(db, familyId)]);
  return { family, viewerId: viewer.id, members };
}

/** Members only: the family's working invite token (null if none). */
export async function getInviteSettings(
  familyId: FamilyId,
): Promise<{ family: FamilySummary; token: InviteToken | null }> {
  if (!(await getCurrentMember(familyId))) notFound();
  const db = await getDb();
  const [family, token] = await Promise.all([
    familyById(db, familyId),
    activeInviteToken(db, familyId),
  ]);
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
