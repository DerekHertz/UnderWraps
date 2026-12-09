import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { redirect } from "next/navigation";
import { getAccount } from "@/account/queries";
import { getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH, signInRedirectPath } from "@/auth/paths";
import { getMyShoppingList } from "@/claims/queries";
import { getMyFamily, isWaitlisted } from "@/family/queries";
import { getMyListPage } from "@/items/editor";
import { MY_LIST_PATH } from "@/lists/paths";
import { getHome } from "@/lists/queries";
import { inViewerCache, TAB_STALE_SECONDS, VIEWER_TABS_TAG } from "@/perf/tabCache";

// What each of the four tabs shows, read once per request and kept by the viewer's browser
// (#97, src/perf/tabCache.ts). These are the app's only caches, and they are private: Next never
// stores them on the server or a CDN, so each holds exactly what the server just rendered for the
// signed-in viewer, already redacted for them (#9). A tab link prefetches its tab's, so a tap
// shows it at once, and the tap's own request to the server brings what changed since. Any of the
// viewer's writes clears the browser's cache (refreshTabs() in the server actions), and so does
// signing out (the session cookie is deleted in a server action).

/**
 * Family: your family's home, or before you have a family, whether you are waiting for a place
 * (the cap, src/family/cap.ts). Signed out: sign-in.
 */
export async function familyTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(async () => {
    const family = await getMyFamily();
    if (family) return { home: await getHome(family.id), waitlisted: false };
    const user = await getCurrentUser();
    if (!user) redirect(SIGN_IN_PATH);
    return { home: null, waitlisted: await isWaitlisted(user.id) };
  });
}

/** My list: your own wishes. Signed out: sign-in, and back. No family yet: home. */
export async function myListTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(() => readMyList(MY_LIST_PATH));
}

/** myListTab() for another address, read fresh: /add, with a shared link to keep (#59). */
export async function readMyList(returnTo: string) {
  if (!(await getCurrentUser())) redirect(signInRedirectPath(returnTo, ""));
  if (!(await getMyFamily())) redirect("/");
  return getMyListPage(returnTo);
}

export async function shoppingTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(getMyShoppingList);
}

export async function accountTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(getAccount);
}
