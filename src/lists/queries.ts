import "server-only";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH } from "@/auth/paths";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import { familyById, familyOfUser, type FamilySummary } from "@/family/store";
import {
  getFamilyHomeView,
  getListView,
  type FamilyHomeView,
  type ListView,
  type Viewer,
} from "./listView";
import { MY_LIST_PATH } from "./paths";

// The session-facing shell for list pages: who is looking comes from the session, never the URL,
// and anything a non-member asks for is a 404.

const memberIdInput = z.uuid().transform((id) => id as MemberId);

/** The signed-in user's member row in their family: sign-in if signed out, 404 if no family. */
async function currentViewer(): Promise<Viewer> {
  const user = await getCurrentUser();
  if (!user) redirect(SIGN_IN_PATH);
  const family = await familyOfUser(await getDb(), user.id);
  const viewer = family && (await getCurrentMember(family.id));
  if (!viewer) notFound();
  return viewer;
}

/** Members only: the family home for `familyId`. */
export async function getHome(
  familyId: FamilySummary["id"],
): Promise<{ family: FamilySummary; home: FamilyHomeView }> {
  const viewer = await getCurrentMember(familyId);
  if (!viewer) notFound();
  const db = await getDb();
  const [family, home] = await Promise.all([
    familyById(db, familyId),
    getFamilyHomeView(db, viewer),
  ]);
  return { family, home };
}

/**
 * `/members/[memberId]`: that member's list. Your own id redirects to your editor; an id that isn't
 * a member of your family (or isn't an id at all) is a 404.
 */
export async function getMemberList(
  rawMemberId: string,
): Promise<{ viewerId: MemberId; list: ListView }> {
  const memberId = memberIdInput.safeParse(rawMemberId);
  if (!memberId.success) notFound();
  const viewer = await currentViewer();
  if (memberId.data === viewer.id) redirect(MY_LIST_PATH);
  const view = await getListView(await getDb(), viewer, memberId.data);
  if (!view) notFound();
  return { viewerId: viewer.id, list: view };
}
