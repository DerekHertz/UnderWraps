import type { RouterTransitionType } from "next";
import { noteNavigation } from "@/ui/history-moves";

/**
 * Every App Router navigation as it starts. Back and Forward ("traverse") restore a page from the
 * client's router cache as it was, so pages that show claims ask the server again (FreshOnReturn).
 */
export function onRouterTransitionStart(url: string, navigationType: RouterTransitionType) {
  noteNavigation(url, navigationType);
}
