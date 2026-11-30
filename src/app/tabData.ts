import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { redirect } from "next/navigation";
import { getAccount } from "@/account/queries";
import { getCurrentUser } from "@/auth/current";
import { SIGN_IN_PATH, signInRedirectPath } from "@/auth/paths";
import { getMyShoppingList } from "@/claims/queries";
import { getMyFamily } from "@/family/queries";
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

/** Family: your family's home, or null before you have a family. Signed out: sign-in. */
export async function familyTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(async () => {
    const family = await getMyFamily();
    if (family) return getHome(family.id);
    if (!(await getCurrentUser())) redirect(SIGN_IN_PATH);
    return null;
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

/** Shopping: every gift you're getting (getMyShoppingList). */
export async function shoppingTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(getMyShoppingList);
}

/** Account: your Google account and your family (getAccount). */
export async function accountTab() {
  "use cache: private";
  cacheLife({ stale: TAB_STALE_SECONDS });
  cacheTag(VIEWER_TABS_TAG);
  return inViewerCache(getAccount);
}
