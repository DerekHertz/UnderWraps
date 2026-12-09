import type { RouterTransitionType } from "next";
import { noteNavigation } from "@/ui/history-moves";

// Back and Forward restore a page from Next's router cache as it was, so claim pages refetch (FreshOnReturn).
export function onRouterTransitionStart(url: string, navigationType: RouterTransitionType) {
  noteNavigation(url, navigationType);
}
