"use client";

import { useEffect } from "react";

/** Where the browser keeps who this app was last shown to: an opaque key, never a name or id. */
export const SESSION_KEY = "underwraps:viewer";

/** Answers with the same opaque key for the browser's session now (src/app/api/viewer/route.ts). */
export const VIEWER_PATH = "/api/viewer";

function stored(): string | null {
  try {
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

/** Records `mine` for the other tabs; false when the browser blocks storage. */
function record(mine: string): boolean {
  try {
    if (window.localStorage.getItem(SESSION_KEY) !== mine) {
      window.localStorage.setItem(SESSION_KEY, mine);
    }
    return true;
  } catch {
    return false;
  }
}

function cover() {
  document.documentElement.style.visibility = "hidden";
}

function uncover() {
  document.documentElement.style.removeProperty("visibility");
}

/** Hides this page, then loads it again for whoever the browser's session is for now. */
function reloadHidden() {
  cover();
  window.location.reload();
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
 *
 * Where the browser blocks storage, there is no record to compare with, so it asks the server
 * instead (askServer).
 */
export function SessionKey({ viewer }: { viewer: string | null }) {
  useEffect(() => {
    const mine = viewer ?? "";
    return record(mine) ? watchStorage(mine) : askServer(mine);
  }, [viewer]);
  return null;
}

function watchStorage(mine: string) {
  const check = () => {
    const now = stored();
    if (now !== null && now !== mine) reloadHidden();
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
}

/** Whose the browser's session cookie is now: "" when signed out or the server can't say. */
async function currentViewer(): Promise<string> {
  try {
    // Signed out, the proxy redirects to sign-in; not following it keeps that page's HTML out.
    const response = await fetch(VIEWER_PATH, { cache: "no-store", redirect: "manual" });
    if (!response.ok) return "";
    const { viewer } = (await response.json()) as { viewer?: unknown };
    return typeof viewer === "string" ? viewer : "";
  } catch {
    return "";
  }
}

/**
 * The same check without storage: the page is covered as the tab leaves view (or the browser's
 * back-forward cache takes it), and when it comes back, or its window takes focus, the server says
 * whose the session is now. The same viewer uncovers it; anyone else, a sign-out, or no answer
 * reloads it. A tab that never left view has nothing covered, and checks on focus.
 */
function askServer(mine: string) {
  let asking = false;
  const check = () => {
    if (asking) return;
    asking = true;
    void currentViewer().then((now) => {
      asking = false;
      if (now !== mine) reloadHidden();
      else if (document.visibilityState === "visible") uncover();
    });
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") cover();
    else check();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) check();
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", cover);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("focus", check);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", cover);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("focus", check);
    uncover();
  };
}
