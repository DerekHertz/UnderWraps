import { getCurrentUser } from "@/auth/current";
import { viewerKey } from "@/perf/tabCache";

/**
 * Whose this browser's session is, as the same opaque key the pages record (viewerKey): a tab that
 * can't use storage asks here when it comes back into view (src/ui/shell/SessionKey.tsx). Only the
 * key, never a name, id or anything of the family's; never cached. Signed out, the proxy redirects
 * the request to sign-in, which the tab reads as "nobody".
 */
export async function GET() {
  const user = await getCurrentUser();
  return Response.json(
    { viewer: user ? viewerKey(user.id) : "" },
    { headers: { "cache-control": "private, no-store" } },
  );
}
