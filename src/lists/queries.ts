import "server-only";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentMember, getCurrentUser, memberOfUser } from "@/auth/current";
import { SIGN_IN_PATH } from "@/auth/paths";
import { getShoppingList } from "@/claims/shopping";
import type { ShoppingList } from "@/claims/totals";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import {
  familyById,
  familyOfUser,
  isFamilyCreator,
  isFamilyMember,
  kidsOnlyManagedBy,
  type BlockingKid,
  type FamilySummary,
} from "@/family/store";
import {
  getFamilyHomeView,
  getGiverList,
  type FamilyHomeView,
  type GiverListView,
  type Viewer,
} from "./listView";
import { MY_LIST_PATH } from "./paths";

// The session-facing shell for list pages: who is looking comes from the session, never the URL,
// and anything a non-member asks for is a 404.

/** A uuid in any letter case, as the lowercase spelling the database returns for member ids. */
const memberIdInput = z.uuid().transform((id) => id.toLowerCase() as MemberId);

/**
 * Members only: the family home for `familyId`, with the viewer's own shopping list for its
 * summary (only what the viewer is getting, never anything about their own wishes).
 */
export async function getHome(
  familyId: FamilySummary["id"],
): Promise<{ family: FamilySummary; home: FamilyHomeView; shopping: ShoppingList }> {
  const viewer = await getCurrentMember(familyId);
  if (!viewer) notFound();
  const db = await getDb();
  const [family, home, shopping] = await Promise.all([
    familyById(db, familyId),
    getFamilyHomeView(db, viewer),
    getShoppingList(db, viewer),
  ]);
  // Removed, or the family deleted, since getCurrentMember: a stale membership, like any other.
  if (!family || !home) notFound();
  return { family, home, shopping };
}

/** Where `/members/[memberId]` takes the signed-in user. */
export type MemberPage =
  | { to: "sign-in" }
  | { to: "not-found" }
  | { to: "my-list" }
  | { to: "list"; viewer: Viewer; memberId: MemberId };

/**
 * Decides `/members/[memberId]` for the session: your own id goes to your editor, and an id that
 * isn't a member of your family (or isn't an id at all) is not found. src/proxy.ts asks this
 * before the page renders, so those answers go out as a real redirect and a real 404.
 */
export async function memberPage(rawMemberId: string): Promise<MemberPage> {
  const memberId = memberIdInput.safeParse(rawMemberId);
  if (!memberId.success) return { to: "not-found" };
  const user = await getCurrentUser();
  if (!user) return { to: "sign-in" };
  const db = await getDb();
  const family = await familyOfUser(db, user.id);
  const viewer = family && (await memberOfUser(family.id, user.id));
  if (!viewer) return { to: "not-found" };
  if (memberId.data === viewer.id) return { to: "my-list" };
  if (!(await isFamilyMember(db, viewer.familyId, memberId.data))) return { to: "not-found" };
  return { to: "list", viewer, memberId: memberId.data };
}

/**
 * `/members/[memberId]`: that member's list, where memberPage() says the session may see it. It is
 * never the viewer's own (that goes to /my-list), so it always carries each wish's claim.
 */
export async function getMemberList(rawMemberId: string): Promise<{
  viewerId: MemberId;
  /** With whose cloth each claimed wish is tied in. */
  list: GiverListView;
  /** Only for the family's creator looking at another adult: kids that would block removing them. */
  removal: { blockedBy: BlockingKid[] } | null;
}> {
  const page = await memberPage(rawMemberId);
  if (page.to === "sign-in") redirect(SIGN_IN_PATH);
  if (page.to === "my-list") redirect(MY_LIST_PATH);
  if (page.to === "not-found") notFound();
  const db = await getDb();
  // Null too for the viewer's own list, which memberPage already sent to /my-list.
  const view = await getGiverList(db, page.viewer, page.memberId);
  if (!view) notFound();
  const removable =
    view.owner.kind === "adult" &&
    (await isFamilyCreator(db, page.viewer.familyId, page.viewer.id));
  const removal = removable ? { blockedBy: await kidsOnlyManagedBy(db, view.owner.id) } : null;
  return { viewerId: page.viewer.id, list: view, removal };
}
