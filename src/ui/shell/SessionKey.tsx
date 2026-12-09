"use client";

import { useLayoutEffect } from "react";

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
  // A layout effect: a page the router shows again from its cache is covered, when it must be,
  // before the browser paints it.
  useLayoutEffect(() => {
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

/** How long a check waits for the server, request and body, before it counts as no answer. */
export const VIEWER_DEADLINE_MS = 5_000;

/** Whose the browser's session cookie is now: "" when signed out or the server can't say in time. */
async function currentViewer(): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced, not only aborted: an answer that ignores the abort still can't hold the check open.
  const deadline = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("");
    }, VIEWER_DEADLINE_MS);
  });
  try {
    return await Promise.race([askViewer(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function askViewer(signal: AbortSignal): Promise<string> {
  try {
    // Signed out, the proxy redirects to sign-in; not following it keeps that page's HTML out.
    const response = await fetch(VIEWER_PATH, { cache: "no-store", redirect: "manual", signal });
    if (!response.ok) return "";
    const { viewer } = (await response.json()) as { viewer?: unknown };
    return typeof viewer === "string" ? viewer : "";
  } catch {
    return "";
  }
}

/**
 * The same check without storage. The page is covered as the tab leaves view (or the browser's
 * back-forward cache takes it), and again before every check: when it comes back, or its window
 * takes focus. Then the server says whose the session is now. Only the answer to the latest check
 * counts: when it is the viewer of every page showing, the page is shown again; anyone else, a
 * sign-out, or no answer in time reloads it, and the cover stays until the reload. Leaving view, or
 * the page going away, drops the answers still to come. A window that only loses focus stays shown:
 * it may still be in view beside another.
 *
 * The cover, and whether the tab is checked, belong to the document, not to one page's guard: the
 * router keeps pages you left in <Activity> and shows them again on Back without loading them, so
 * a page leaving never shows the tab while it is unchecked, and a page arriving while it is keeps
 * it covered and asks again. Every page in a tab is for one viewer, its first page's: a page made
 * for anyone else (the cached one refreshed after a switch, or the sign-in page after a sign-out)
 * reloads the tab covered, dropping the other person's pages. If no page with a guard takes over,
 * the tab reloads covered too. See tab (below).
 *
 * Once set up, the listeners stay for the life of the document: the router can show the next
 * page's loading shell before that page's guard starts. Leaving view, coming back or taking focus
 * while no guard is there covers the tab, unchecked, so the next guard asks before anything
 * shows; if none comes, the tab reloads covered.
 */
function askServer(mine: string) {
  const guard: Guard = { mine };
  tab.guards.add(guard);
  if (!tab.listening) listen();
  clearTimeout(tab.orphaned);
  if (tab.reloading) cover();
  // A page made for someone else than the tab's viewer: the tab holds two people's pages.
  else if (tab.viewer !== null && tab.viewer !== mine) reloadCovered();
  else {
    tab.viewer = mine;
    if (document.visibilityState === "hidden") leave();
    else if (tab.unchecked) check();
  }
  return () => {
    tab.guards.delete(guard);
    if (tab.guards.size > 0) return;
    // With pages left showing, the latest check is still out for them, or the tab's return asks.
    // With none, its answer counts for nothing: the next page's guard asks for itself.
    tab.latest += 1;
    orphan();
  };
}

/** No guard is showing: unless a page's guard comes, reload covered, never shown unchecked. */
function orphan() {
  clearTimeout(tab.orphaned);
  if (tab.reloading || !tab.unchecked) return;
  tab.orphaned = setTimeout(() => {
    if (tab.guards.size === 0 && tab.unchecked && !tab.reloading) reloadCovered();
  }, 0);
}

type Guard = { mine: string };

/** This document's check, shared by every page's guard (askServer). */
type TabState = {
  /** The guards of the pages showing now. */
  guards: Set<Guard>;
  /** Counts checks; an answer counts only while its check is still the latest one. */
  latest: number;
  /** Covered until an answer says the session is still the tab's viewer. */
  unchecked: boolean;
  /** Once a reload has started, nothing shows the page again before it lands. */
  reloading: boolean;
  /** Whose pages this tab holds: its first page's viewer, until the reload. */
  viewer: string | null;
  /** The reload due when the last guard went away unchecked, unless another page's comes. */
  orphaned: ReturnType<typeof setTimeout> | undefined;
  /** Whether the document's listeners are set up; they stay until the document goes. */
  listening: boolean;
};

function freshTab(): TabState {
  return {
    guards: new Set(),
    latest: 0,
    unchecked: false,
    reloading: false,
    viewer: null,
    orphaned: undefined,
    listening: false,
  };
}

let tab = freshTab();

/** For tests: a new document, as a reload gives. */
export function resetTabForTests() {
  clearTimeout(tab.orphaned);
  stopListening();
  tab = freshTab();
}

function check() {
  // No page's guard to ask for: stay covered until one comes (leave).
  if (tab.guards.size === 0) return leave();
  cover();
  tab.unchecked = true;
  const ask = ++tab.latest;
  void currentViewer().then((now) => {
    if (ask !== tab.latest) return;
    if (tab.guards.size === 0 || now !== tab.viewer) reloadCovered();
    else if (!tab.reloading && document.visibilityState === "visible") {
      tab.unchecked = false;
      uncover();
    }
  });
}

function reloadCovered() {
  tab.latest += 1;
  tab.reloading = true;
  reloadHidden();
}

function leave() {
  tab.latest += 1;
  tab.unchecked = true;
  cover();
  if (tab.guards.size === 0) orphan();
}

function onVisibility() {
  if (document.visibilityState === "hidden") leave();
  else check();
}

function onPageShow(event: PageTransitionEvent) {
  if (event.persisted) check();
}

function listen() {
  tab.listening = true;
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("focus", check);
}

function stopListening() {
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("pagehide", leave);
  window.removeEventListener("pageshow", onPageShow);
  window.removeEventListener("focus", check);
}
