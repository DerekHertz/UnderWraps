import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import { getMyMember } from "@/family/queries";
import { offListGiftsIGave, withOffListGifts, type ShoppingTab } from "@/off-list/shopping";
import { timed } from "@/perf/timing";
import { SHOPPING_PATH } from "./paths";
import { getShoppingList } from "./shopping";

/**
 * `/shopping` for the session: the signed-in member's own shopping list, with the gifts they bought
 * off each person's list (DER-105). Signed out goes to sign-in; no family yet goes home, where they
 * can start one.
 */
export async function getMyShoppingList(): Promise<ShoppingTab> {
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath(SHOPPING_PATH, ""));
  const me = await getMyMember();
  if (!me) redirect("/");
  const db = await getDb();
  const viewer = { id: me.id, familyId: me.familyId };
  return timed("shopping", async () => {
    const [list, given] = await Promise.all([
      getShoppingList(db, viewer),
      offListGiftsIGave(db, viewer),
    ]);
    return withOffListGifts(list, given);
  });
}
