"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const noChange = () => () => {};

/**
 * `children`, except in the server's HTML and while React hydrates it. A page the client router
 * renders (a tab tap) mounts it fresh and shows `children` at once; a page loaded from its address
 * shows them only once React owns them. Links in it then always navigate in the client: a link in
 * the first HTML can be tapped before hydration, and that tap is a full page load (#89).
 */
export function AfterHydration({ children }: { children: ReactNode }) {
  const inClient = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  return inClient ? children : null;
}
