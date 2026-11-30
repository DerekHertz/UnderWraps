// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Destination } from "@/ui/shell/AppBar";

// The bar's own reads never run here: only the fallback it shows before them is rendered.
vi.mock("@/auth/current", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/family/queries", () => ({ getMyMember: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { SignedInHeader } = await import("./SignedInHeader");

afterEach(cleanup);

/** What a page shows for the bar until the session is read: the Suspense fallback. */
function fallbackOf(current: Destination): ReactElement {
  const element = SignedInHeader({ current }) as ReactElement<{ fallback?: ReactNode }>;
  const fallback = element.props.fallback;
  if (!isValidElement(fallback)) throw new Error("The bar has no fallback in the page's shell.");
  return fallback;
}

describe("SignedInHeader's static shell (#89)", () => {
  it.each([
    ["family", "Family"],
    ["my-list", "My list"],
    ["shopping", "Shopping"],
    ["account", "Account"],
  ] as const)("is the tab bar with %s marked, before the session is read", (current, label) => {
    render(fallbackOf(current));
    const tabs = within(screen.getByRole("banner")).getAllByRole("navigation", { name: "Main" });
    const tabBar = tabs.at(-1)!;
    expect(
      within(tabBar)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Family", "My list", "Shopping", "Account"]);
    expect(within(tabBar).getByRole("link", { name: label })).toHaveProperty("ariaCurrent", "page");
    // Nothing about the viewer: their bundle and name come with the session.
    expect(screen.getByRole("banner").querySelector("svg use[href='#uw-body']")).toBeNull();
    expect(screen.getByRole("banner").innerHTML).not.toContain("Signed in as");
  });
});
