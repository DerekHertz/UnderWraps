import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import { getMyMember } from "@/family/queries";
import { timed } from "@/perf/timing";
import { SHOPPING_PATH } from "./paths";
import { getShoppingList } from "./shopping";
import type { ShoppingList } from "./totals";

/**
 * `/shopping` for the session: the signed-in member's own shopping list. Signed out goes to
 * sign-in; no family yet goes home, where they can start one.
 */
export async function getMyShoppingList(): Promise<ShoppingList> {
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath(SHOPPING_PATH, ""));
  const me = await getMyMember();
  if (!me) redirect("/");
  const db = await getDb();
  return timed("shopping", () => getShoppingList(db, { id: me.id, familyId: me.familyId }));
}
