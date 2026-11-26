import { redirect } from "next/navigation";
import { signOutToSignIn } from "@/auth/actions";
import { getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH } from "@/auth/paths";
import { AppHeader, type NavItem } from "@/ui/AppHeader";
import { initialOf } from "@/ui/gift";

/**
 * The app header for the signed-in person, with sign-out. Reads the session, so render it inside
 * <Suspense>. A cookie whose session is gone (expired, signed out elsewhere) passes the proxy's
 * optimistic check; this is where it is caught and sent to sign-in.
 */
export async function SignedInHeader({
  nav = [],
  accountCurrent = false,
}: {
  nav?: NavItem[];
  accountCurrent?: boolean;
}) {
  const user = await getCurrentUser();
  if (!user) redirect(SIGN_IN_PATH);
  const name = user.name ?? user.email ?? "You";
  return (
    <AppHeader
      nav={nav}
      viewer={{ name, initial: initialOf(name) }}
      accountCurrent={accountCurrent}
      signOut={signOutToSignIn}
    />
  );
}
