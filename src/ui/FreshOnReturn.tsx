"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// When the browser's Back or Forward last moved, in page time. Module scope, so it is set before
// the page it leads to shows again.
let poppedAt = Number.NEGATIVE_INFINITY;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    poppedAt = performance.now();
  });
}

/** Back or Forward shows a page within this long of the history move. */
const RESTORE_WINDOW_MS = 1_000;

/**
 * Asks the server again for a page the browser's Back or Forward brought back (#75). Next restores
 * those from its client cache as they were when you left, so without this a gift someone claimed
 * in the meantime would still look open. A tap on a link already asks the server; this covers the
 * history buttons, and the browser's own back-forward cache. Render it on pages that show claims.
 */
export function FreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    // React keeps a page you left in <Activity> and runs this again when it shows once more. A
    // history move commits inside Next's own popstate handler, before ours has noted the time,
    // so look once that event is over.
    const check = setTimeout(() => {
      if (performance.now() - poppedAt < RESTORE_WINDOW_MS) router.refresh();
    }, 0);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) router.refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      clearTimeout(check);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [router]);
  return null;
}
