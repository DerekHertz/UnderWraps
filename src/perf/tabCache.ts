import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { updateTag } from "next/cache";

// Each tab's `"use cache: private"` data (src/app/tabData.ts, #97) is never stored on the server:
// only this viewer's browser keeps it, for the session.

/** Next's minimum for a private cache to be included in a route's App Shell (the tab prefetch). */
export const TAB_STALE_SECONDS = 5 * 60;

export const VIEWER_TABS_TAG = "viewer-tabs";

/** `refresh()` alone keeps prefetched data; this also drops every cached tab and prefetch. */
export function refreshTabs(): void {
  updateTag(VIEWER_TABS_TAG);
}

const viewerCache = new AsyncLocalStorage<true>();

export function inViewerCache<T>(read: () => Promise<T>): Promise<T> {
  return viewerCache.run(true, read);
}

/** Next refuses `connection()` in a private cache, which getCurrentUser() otherwise awaits. */
export function insideViewerCache(): boolean {
  return viewerCache.getStore() === true;
}

/** A hash of the user id: it tells two people apart and says nothing else. */
export function viewerKey(userId: string): string {
  return createHash("sha256")
    .update(`underwraps-viewer:${userId}`)
    .digest("base64url")
    .slice(0, 22);
}
