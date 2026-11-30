import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath, SIGN_IN_PATH } from "@/auth/paths";
import { getMyMember } from "@/family/queries";
import { AfterHydration } from "@/ui/shell/AfterHydration";
import { AppBar, type Destination } from "@/ui/shell/AppBar";

type HeaderProps = {
  current?: Destination;
  returnTo?: Promise<string>;
};

/**
 * The brand bar for the signed-in person. The bar itself, with its tabs and `current` marked, is in
 * the page's static shell, so it's there the moment a tab is tapped (#89): only the viewer's own
 * bundle waits for the session. Before, the whole bar waited for it, so every tap took the tab bar
 * off the screen for a server round trip and lit the tapped tab only when the data came.
 *
 * On a page loaded from its address the shell's bar waits for hydration (AfterHydration), as the
 * whole bar did before, so none of its links is ever a full page load.
 */
export function SignedInHeader(props: HeaderProps) {
  return (
    <Suspense
      fallback={
        <AfterHydration>
          <AppBar current={props.current} />
        </AfterHydration>
      }
    >
      <ViewerHeader {...props} />
    </Suspense>
  );
}

/**
 * The bar with the viewer in it. A cookie whose session is gone (expired, signed out elsewhere)
 * passes the proxy's optimistic check; this is where it is caught and sent to sign-in, and back to
 * `returnTo` after (a page whose address carries something to keep, like /add's shared link, passes
 * it).
 */
async function ViewerHeader({ current, returnTo }: HeaderProps) {
  const user = await getCurrentUser();
  if (!user) redirect(returnTo ? signInRedirectPath(await returnTo, "") : SIGN_IN_PATH);
  const name = user.name ?? user.email ?? "You";
  // Your cloth is your member's, the one the family sees on your bundle; before you join a family
  // there is no member yet, and your account's id stands in.
  const member = await getMyMember();
  return <AppBar current={current} viewer={{ name, clothKey: member?.id ?? user.id }} />;
}
