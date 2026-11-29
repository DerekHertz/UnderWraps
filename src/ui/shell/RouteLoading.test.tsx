// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it } from "vitest";
import AccountLoading from "@/app/account/loading";
import AddLoading from "@/app/add/loading";
import KidsLoading from "@/app/kids/loading";
import MemberLoading from "@/app/members/[memberId]/loading";
import MyListLoading from "@/app/my-list/loading";
import SettingsLoading from "@/app/settings/loading";
import ShoppingLoading from "@/app/shopping/loading";

// What a tap shows until a page's own shell arrives (#75). e2e/loading-shell.spec.ts measures the
// pages' own fallbacks in a browser; these are the route-level ones, which only a client navigation
// shows.
afterEach(cleanup);

const LOADERS: [string, ComponentType][] = [
  ["/account", AccountLoading],
  ["/add", AddLoading],
  ["/kids", KidsLoading],
  ["/members/[memberId]", MemberLoading],
  ["/my-list", MyListLoading],
  ["/settings", SettingsLoading],
  ["/shopping", ShoppingLoading],
];

describe("route loading states", () => {
  it.each(LOADERS)("%s tells a screen reader it is loading", (_route, Loading) => {
    const { container } = render(<Loading />);
    const placeholders = [...container.querySelectorAll(".motion-safe\\:animate-pulse")];
    expect(placeholders.length).toBeGreaterThan(0);
    for (const node of placeholders) {
      const status = node.closest('[role="status"]');
      const named = !!status?.getAttribute("aria-label")?.trim();
      expect(named || !!node.closest('[aria-busy="true"]')).toBe(true);
    }
  });

  it("a member's list keeps the page's frame: the band, the filter's row, then the pile", () => {
    const { container } = render(<MemberLoading />);
    const skeleton = container.querySelector('[role="status"][aria-label="Loading their list"]');
    expect(skeleton).not.toBeNull();
    expect(skeleton!.querySelector(".band .band-back + .band-row")).not.toBeNull();
    expect(skeleton!.querySelector(".snow-sheet .pile-toolbar + .pile")).not.toBeNull();
  });
});
