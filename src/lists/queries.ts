import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH } from "@/auth/paths";
import { getShoppingList } from "@/claims/shopping";
import type { ShoppingList } from "@/claims/totals";
import { getDb } from "@/db";
import { getMyMemberIn, membershipOf } from "@/family/queries";
import { timed } from "@/perf/timing";
import type { MemberId } from "@/db/ids";
import {
  familyById,
  isFamilyCreator,
  kidsOnlyManagedBy,
  membershipOfUserWith,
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

const memberIdInput = z.uuid().transform((id) => id.toLowerCase() as MemberId);

/** Members only. `shopping` is only what the viewer is getting, never their own wishes. */
export async function getHome(
  familyId: FamilySummary["id"],
): Promise<{ family: FamilySummary; home: FamilyHomeView; shopping: ShoppingList }> {
  const viewer = await getMyMemberIn(familyId);
  if (!viewer) notFound();
  const db = await getDb();
  const [family, home, shopping] = await timed("home", () =>
    Promise.all([
      familyById(db, familyId),
      getFamilyHomeView(db, viewer),
      getShoppingList(db, viewer),
    ]),
  );
  if (!family || !home) notFound();
  return { family, home, shopping };
}

export type MemberPage =
  | { to: "sign-in" }
  | { to: "not-found" }
  | { to: "my-list" }
  | { to: "list"; viewer: Viewer; memberId: MemberId };

/**
 * src/proxy.ts asks this before the page renders, so these answers go out as a real redirect and a
 * real 404.
 */
export function memberPage(rawMemberId: string): Promise<MemberPage> {
  return decideMemberPage(rawMemberId, true);
}

/**
 * memberPage(), checking that the member is in the viewer's family only when `checkFamily`. The
 * page skips it safely: getGiverList() finds no such member in the family and answers null, a 404.
 */
async function decideMemberPage(rawMemberId: string, checkFamily: boolean): Promise<MemberPage> {
  const memberId = memberIdInput.safeParse(rawMemberId);
  if (!memberId.success) return { to: "not-found" };
  const user = await getCurrentUser();
  if (!user) return { to: "sign-in" };
  // The viewer's membership first, so someone with no family (or removed from it) is turned away by
  // that read alone. With `checkFamily`, the same read also looks for the member in that family.
  let viewer: Viewer | undefined;
  let inFamily = true;
  if (checkFamily) {
    const found = await timed("member-check", async () =>
      membershipOfUserWith(await getDb(), user.id, memberId.data),
    );
    viewer = found?.member;
    inFamily = found?.memberInFamily ?? false;
  } else {
    viewer = (await membershipOf(user.id))?.member;
  }
  if (!viewer) return { to: "not-found" };
  if (memberId.data === viewer.id) return { to: "my-list" };
  if (!inFamily) return { to: "not-found" };
  return { to: "list", viewer, memberId: memberId.data };
}

export const getMemberList = cache(async function getMemberList(rawMemberId: string): Promise<{
  viewerId: MemberId;
  list: GiverListView;
  /** Only for the family's creator looking at another adult. */
  removal: { blockedBy: BlockingKid[] } | null;
}> {
  const page = await decideMemberPage(rawMemberId, false);
  if (page.to === "sign-in") redirect(SIGN_IN_PATH);
  if (page.to === "my-list") redirect(MY_LIST_PATH);
  if (page.to === "not-found") notFound();
  const db = await getDb();
  const [view, creator] = await timed("list", () =>
    Promise.all([
      getGiverList(db, page.viewer, page.memberId),
      isFamilyCreator(db, page.viewer.familyId, page.viewer.id),
    ]),
  );
  if (!view) notFound();
  const removable = view.owner.kind === "adult" && creator;
  const removal = removable ? { blockedBy: await kidsOnlyManagedBy(db, view.owner.id) } : null;
  return { viewerId: page.viewer.id, list: view, removal };
});
