"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { forgetTraversal, takeTraversalTo } from "./history-moves";

/**
 * Asks the server again for a page the browser's Back or Forward brought back (#75). Next restores
 * those from its client cache as they were when you left, so without this a gift someone claimed
 * in the meantime would still look open. A tap on a link already asks the server; this covers the
 * history buttons, and the browser's own back-forward cache. Render it on pages that show claims.
 *
 * Next reports a Back or Forward before the page it leads to shows (src/instrumentation-client.ts),
 * so however late the page shows, it refreshes once, and a later tap never refreshes again.
 */
export function FreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    // React keeps a page you left in <Activity> and runs this again when it shows once more.
    if (takeTraversalTo(window.location.href)) router.refresh();
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      forgetTraversal();
      router.refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [router]);
  return null;
}
