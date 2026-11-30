"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect } from "react";

/**
 * Tells the bar's click guard (./navGuard.ts) that React owns the bar's links, and sends a click it
 * held to the router. It hydrates in the same commit as the links beside it, so from then on every
 * click is theirs.
 */
export function NavOwner() {
  const router = useRouter();
  useLayoutEffect(() => {
    const guard = window.__navGuard;
    if (!guard || guard.owned) return;
    guard.owned = true;
    const held = guard.held;
    guard.held = null;
    if (held) router.push(held);
  }, [router]);
  return null;
}
