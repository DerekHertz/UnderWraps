import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath, SIGN_IN_PATH } from "@/auth/paths";
import { getMyMember } from "@/family/queries";
import { viewerKey } from "@/perf/tabCache";
import { AppBar, ViewerBadge, type Destination } from "@/ui/shell/AppBar";
import { SessionKey } from "@/ui/shell/SessionKey";

type HeaderProps = {
  current?: Destination;
  returnTo?: Promise<string>;
};

/**
 * The brand bar for the signed-in person. The bar itself, with its tabs and `current` marked, is in
 * the page's static shell, so it's there the moment a tab is tapped (#89): only the viewer's own
 * bundle waits for the session, in its own small boundary inside the account disc. Its links are
 * the same elements before and after, so a press or the focus on one isn't lost when the viewer
 * comes (#94).
 */
export function SignedInHeader({ current, returnTo }: HeaderProps) {
  return (
    <AppBar
      current={current}
      me={
        <Suspense fallback={null}>
          <SignedInViewer returnTo={returnTo} />
        </Suspense>
      }
    />
  );
}

/**
 * The viewer's bundle and name. A cookie whose session is gone (expired, signed out elsewhere)
 * passes the proxy's optimistic check; this is where it is caught and sent to sign-in, and back to
 * `returnTo` after (a page whose address carries something to keep, like /add's shared link, passes
 * it).
 */
async function SignedInViewer({ returnTo }: Pick<HeaderProps, "returnTo">) {
  const user = await getCurrentUser();
  if (!user) redirect(returnTo ? signInRedirectPath(await returnTo, "") : SIGN_IN_PATH);
  const name = user.name ?? user.email ?? "You";
  // Your cloth is your member's, the one the family sees on your bundle; before you join a family
  // there is no member yet, and your account's id stands in.
  const member = await getMyMember();
  return (
    <>
      <ViewerBadge name={name} clothKey={member?.id ?? user.id} />
      <SessionKey viewer={viewerKey(user.id)} />
    </>
  );
}
