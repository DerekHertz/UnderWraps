import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import Home from "@/app/page";
import MemberListPage from "@/app/members/[memberId]/page";
import ShoppingPage from "@/app/shopping/page";
import { FreshOnReturn } from "./FreshOnReturn";

// The pages that show claims render FreshOnReturn (#75), so Back and Forward never show a gift as
// open after someone else claimed it. Each page's own element tree, as it returns it: no data is
// read and no child component runs.

function renders(node: ReactNode, component: unknown): boolean {
  if (Array.isArray(node)) return node.some((child) => renders(child, component));
  if (!isValidElement<{ children?: ReactNode }>(node)) return false;
  return node.type === component || renders(node.props.children, component);
}

const params = Promise.resolve({ memberId: "00000000-0000-4000-8000-000000000000" });

describe("pages that show claims refresh on Back and Forward", () => {
  it.each([
    ["the family home", () => Home()],
    ["a member's list", () => MemberListPage({ params } as PageProps<"/members/[memberId]">)],
    ["my shopping list", () => ShoppingPage()],
  ])("%s renders FreshOnReturn", (_page, page) => {
    expect(renders(page(), FreshOnReturn)).toBe(true);
  });
});
