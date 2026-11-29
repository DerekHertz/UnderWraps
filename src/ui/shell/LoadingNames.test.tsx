// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react";
import { isValidElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import AccountLoading from "@/app/account/loading";
import AccountPage from "@/app/account/page";
import AddLoading from "@/app/add/loading";
import ShareHelpPage from "@/app/help/share/page";
import JoinPage from "@/app/join/[token]/page";
import KidsLoading from "@/app/kids/loading";
import KidsPage from "@/app/kids/page";
import KidListPage from "@/app/members/[memberId]/edit/page";
import MemberLoading from "@/app/members/[memberId]/loading";
import MemberListPage from "@/app/members/[memberId]/page";
import MyListLoading from "@/app/my-list/loading";
import { ImportScreen } from "@/app/my-list/import/ImportScreen";
import { MyListScreen } from "@/app/my-list/MyListScreen";
import Home from "@/app/page";
import SettingsLoading from "@/app/settings/loading";
import SettingsPage from "@/app/settings/page";
import ShoppingLoading from "@/app/shopping/loading";
import ShoppingPage from "@/app/shopping/page";

// Every loading fallback a person can see is a loading status with a name (#75): the route
// loading.tsx a tap shows, and each page's own Suspense fallback, which a first load streams. A busy
// region alone is not enough, and neither is a status with no name: a screen reader says nothing.
afterEach(cleanup);

/** Every placeholder block (Skeleton, and the band's pale bars). */
const PLACEHOLDER = ".motion-safe\\:animate-pulse";

/** That `ui` is a named loading status, and every placeholder in it sits inside one. */
function expectNamedStatus(ui: ReactNode, name: string) {
  const { container } = render(ui);
  expect(within(container).getByRole("status", { name })).toBeTruthy();
  const placeholders = [...container.querySelectorAll(PLACEHOLDER)];
  expect(placeholders.length).toBeGreaterThan(0);
  const unnamed = placeholders.filter(
    (node) => !node.closest('[role="status"]')?.getAttribute("aria-label")?.trim(),
  );
  expect(unnamed).toEqual([]);
}

const ROUTES: [string, string, ComponentType][] = [
  ["/account", "Loading your account", AccountLoading],
  ["/add", "Loading your list", AddLoading],
  ["/kids", "Loading your kids", KidsLoading],
  ["/members/[memberId]", "Loading their list", MemberLoading],
  ["/my-list", "Loading your list", MyListLoading],
  ["/settings", "Loading family settings", SettingsLoading],
  ["/shopping", "Loading your shopping list", ShoppingLoading],
];

describe("route loading.tsx", () => {
  it.each(ROUTES)("%s is a loading status named %s", (_route, name, Loading) => {
    expectNamedStatus(<Loading />, name);
  });
});

/** The fallbacks of the Suspense boundaries in a page's own element tree (no data is read). */
function fallbacks(node: ReactNode): ReactNode[] {
  if (Array.isArray(node)) return node.flatMap(fallbacks);
  if (!isValidElement<{ children?: ReactNode; fallback?: ReactNode }>(node)) return [];
  const own = node.type === Suspense && node.props.fallback ? [node.props.fallback] : [];
  return [...own, ...fallbacks(node.props.children)];
}

const memberParams = Promise.resolve({ memberId: "00000000-0000-4000-8000-000000000000" });

const PAGES: [string, string, () => ReactNode][] = [
  ["the family home", "Loading your family", () => Home()],
  [
    "a member's list",
    "Loading their list",
    () => MemberListPage({ params: memberParams } as PageProps<"/members/[memberId]">),
  ],
  [
    "a kid's list editor",
    "Loading their list",
    () => KidListPage({ params: memberParams } as PageProps<"/members/[memberId]/edit">),
  ],
  ["my list", "Loading your list", () => MyListScreen({})],
  [
    "adding wishes from links",
    "Loading your links",
    () => ImportScreen({ kidId: Promise.resolve(null) }),
  ],
  ["my shopping list", "Loading your shopping list", () => ShoppingPage()],
  ["kids I manage", "Loading your kids", () => KidsPage()],
  ["family settings", "Loading family settings", () => SettingsPage()],
  ["your account", "Loading your account", () => AccountPage()],
  ["sharing links", "Loading the steps", () => ShareHelpPage()],
  [
    "an invite link",
    "Loading the invite",
    () => JoinPage({ params: Promise.resolve({ token: "invite" }) } as PageProps<"/join/[token]">),
  ],
];

describe("pages' own Suspense fallbacks", () => {
  it.each(PAGES)("%s's fallback is a loading status named %s", (_page, name, page) => {
    const found = fallbacks(page());
    expect(found.length).toBeGreaterThan(0);
    for (const fallback of found) expectNamedStatus(fallback, name);
  });
});
