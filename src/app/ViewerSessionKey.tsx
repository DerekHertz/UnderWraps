import { getCurrentUser } from "@/auth/current";
import { viewerKey } from "@/perf/tabCache";
import { SessionKey } from "@/ui/shell/SessionKey";

/**
 * Records the signed-in viewer for the app's other tabs (src/ui/shell/SessionKey.tsx), on a page
 * without the signed-in header, which records them itself (src/app/SignedInHeader.tsx). Every page
 * a sign-in can come back to has one or the other, so a tab that kept someone else's pages drops
 * them whichever page the sign-in lands on, an invite (/join) included (#97). Reads the session, so
 * it goes in a Suspense boundary; signed out, it records nothing (the sign-in page does that).
 */
export async function ViewerSessionKey() {
  const user = await getCurrentUser();
  return user ? <SessionKey viewer={viewerKey(user.id)} /> : null;
}
