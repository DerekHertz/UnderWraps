import "server-only";
import { redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import type { MemberId } from "@/db/ids";
import { getMyFamily } from "@/family/queries";
import type { FamilySummary } from "@/family/store";
import { ACCOUNT_PATH } from "./paths";

/** What `/account` shows. `family` is null until you start or join one. */
export type Account = {
  email: string | null;
  family: (FamilySummary & { me: { id: MemberId; displayName: string } }) | null;
};

/** The signed-in person's account, from the session alone; signed out goes to sign-in. */
export async function getAccount(): Promise<Account> {
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath(ACCOUNT_PATH, ""));
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  return {
    email: user.email,
    family: family && me ? { ...family, me: { id: me.id, displayName: me.displayName } } : null,
  };
}
