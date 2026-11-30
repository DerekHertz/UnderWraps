import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { updateTag } from "next/cache";

// The four tabs' data, kept per viewer in the browser (#97). src/app/tabData.ts reads each tab
// inside a `"use cache: private"` function, which Next never stores on the server: it renders it on
// every request and prefetch, and the browser's router keeps the result for its tab of the app,
// for this session. So a tab tapped again shows what it last showed at once, and the tap's own
// request to the server swaps in what's new.

/**
 * How long the browser may show a tab from its cache before it fetches the tab again: Next's
 * minimum for including a private cache in a route's App Shell, the prefetch every tab link makes.
 * The tap still asks the server every time, so this bounds only what shows first, not what stays.
 */
export const TAB_STALE_SECONDS = 5 * 60;

/** The tag on every tab's private cache (src/app/tabData.ts). */
export const VIEWER_TABS_TAG = "viewer-tabs";

/**
 * After a write by the viewer, in its server action: the page re-renders in the action's response,
 * as with `refresh()`, and the browser drops every cached tab and prefetch too, so whichever tab
 * they open next shows their write at once. (`refresh()` alone keeps prefetched data.) No server
 * cache holds the tag: it only names what the browser drops.
 */
export function refreshTabs(): void {
  updateTag(VIEWER_TABS_TAG);
}

const viewerCache = new AsyncLocalStorage<true>();

/** Runs `read` as a tab's private cache: getCurrentUser() reads the session there directly. */
export function inViewerCache<T>(read: () => Promise<T>): Promise<T> {
  return viewerCache.run(true, read);
}

/**
 * Whether this is a tab's private cache (inViewerCache). Next renders those only at request time,
 * and refuses `connection()` in them, which getCurrentUser() otherwise awaits so that a session is
 * never prerendered.
 */
export function insideViewerCache(): boolean {
  return viewerCache.getStore() === true;
}

/**
 * The key a page records for its viewer (src/ui/shell/SessionKey.tsx), so another tab of the app
 * can tell that the session changed and drop its cached pages. A hash of the user id: it tells two
 * people apart and says nothing else.
 */
export function viewerKey(userId: string): string {
  return createHash("sha256")
    .update(`underwraps-viewer:${userId}`)
    .digest("base64url")
    .slice(0, 22);
}
