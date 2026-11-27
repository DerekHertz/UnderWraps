import "server-only";
import { redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import { getMyFamily } from "@/family/queries";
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
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  if (!me) redirect("/");
  return getShoppingList(await getDb(), { id: me.id, familyId: me.familyId });
}
