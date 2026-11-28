import "server-only";
import { redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import { getMyFamily } from "@/family/queries";
import { leavePreview, type BlockingKid, type FamilySummary } from "@/family/store";
import { ACCOUNT_PATH } from "./paths";

/** What `/account` shows. `family` is null until you start or join one. */
export type Account = {
  email: string | null;
  family:
    | (FamilySummary & {
        me: { id: MemberId; displayName: string };
        /** What "Leave family" would do now: delete the family, or be blocked by these kids. */
        leave: { lastAdult: boolean; blockedBy: BlockingKid[] };
      })
    | null;
};

/** The signed-in person's account, from the session alone; signed out goes to sign-in. */
export async function getAccount(): Promise<Account> {
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath(ACCOUNT_PATH, ""));
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  if (!family || !me) return { email: user.email, family: null };
  return {
    email: user.email,
    family: {
      ...family,
      me: { id: me.id, displayName: me.displayName },
      leave: await leavePreview(await getDb(), family.id, me.id),
    },
  };
}
