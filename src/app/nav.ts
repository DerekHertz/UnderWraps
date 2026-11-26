import { MY_LIST_PATH } from "@/lists/paths";
import type { NavItem } from "@/ui/AppHeader";

/** The signed-in app's main nav, with the page you're on (if it's one of these) marked current. */
export function mainNav(current?: "family" | "my-list"): NavItem[] {
  return [
    { href: "/", label: "Family", current: current === "family" },
    { href: MY_LIST_PATH, label: "My list", current: current === "my-list" },
  ];
}
