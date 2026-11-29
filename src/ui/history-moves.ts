import type { RouterTransitionType } from "next";

// The browser's Back and Forward, as the App Router sees them (#75). src/instrumentation-client.ts
// passes every router navigation here as it starts, before the page it leads to commits; a page that
// shows claims asks whether it was brought back by one (FreshOnReturn).

/** Where the last Back or Forward went, until a page there takes it. Null after any other move. */
let traversedTo: string | null = null;

function absolute(url: string): string {
  return new URL(url, window.location.href).href;
}

/** A router navigation starting: Back or Forward ("traverse"), or a tap, push or replace. */
export function noteNavigation(url: string, type: RouterTransitionType): void {
  traversedTo = type === "traverse" ? absolute(url) : null;
}

/**
 * Whether the page at `href` was just brought back by Back or Forward, and nothing has asked yet.
 * True at most once per history move, however long the page took to show and however many times
 * it shows after.
 */
export function takeTraversalTo(href: string): boolean {
  if (traversedTo === null || traversedTo !== absolute(href)) return false;
  traversedTo = null;
  return true;
}

/** The browser restored the whole document from its back-forward cache: nothing is pending. */
export function forgetTraversal(): void {
  traversedTo = null;
}
