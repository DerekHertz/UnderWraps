"use client";

import { useEffect } from "react";

/** Where the browser keeps who this app was last shown to: an opaque key, never a name or id. */
export const SESSION_KEY = "underwraps:viewer";

function stored(): string | null {
  try {
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

/**
 * Drops this tab's whole client cache when the browser's session changes in another tab (#97).
 * The tabs keep each viewer's pages in the router's memory (src/app/tabData.ts); signing out here
 * clears it, but a sign-out or a different person signing in in another tab only changes the
 * shared cookie. Every page the signed-in viewer sees records an opaque key for them (`viewer`;
 * the sign-in page records `null`), and a page whose viewer is no longer the one recorded reloads,
 * so it never shows one person's cached pages to the next. It checks when another tab records a
 * key, and when this one comes back into view, since a tab in the background, or in the browser's
 * back-forward cache, may have missed it.
 */
export function SessionKey({ viewer }: { viewer: string | null }) {
  useEffect(() => {
    const mine = viewer ?? "";
    if (stored() !== mine) {
      try {
        window.localStorage.setItem(SESSION_KEY, mine);
      } catch {
        // Storage blocked: nothing to compare with, so nothing more to do.
        return;
      }
    }
    const check = () => {
      const now = stored();
      if (now !== null && now !== mine) window.location.reload();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY) check();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [viewer]);
  return null;
}
