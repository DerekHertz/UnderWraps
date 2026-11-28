import { redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath, SIGN_IN_PATH } from "@/auth/paths";
import { getMyFamily } from "@/family/queries";
import { AppBar, type Destination } from "@/ui/shell/AppBar";

/**
 * The brand bar for the signed-in person. Reads the session, so render it inside <Suspense>; it
 * sits over the page's band, so its fallback can be nothing. A cookie whose session is gone
 * (expired, signed out elsewhere) passes the proxy's optimistic check; this is where it is caught
 * and sent to sign-in, and back to `returnTo` after (a page whose address carries something to keep,
 * like /add's shared link, passes it).
 */
export async function SignedInHeader({
  current,
  returnTo,
}: {
  current?: Destination;
  returnTo?: Promise<string>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect(returnTo ? signInRedirectPath(await returnTo, "") : SIGN_IN_PATH);
  const name = user.name ?? user.email ?? "You";
  // Your cloth is your member's, the one the family sees on your bundle; before you join a family
  // there is no member yet, and your account's id stands in.
  const family = await getMyFamily();
  const member = family && (await getCurrentMember(family.id));
  return <AppBar current={current} viewer={{ name, clothKey: member?.id ?? user.id }} />;
}
