// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EntryTitle } from "./EntryTitle";

afterEach(cleanup);

describe("a gift's name on the shopping list", () => {
  it("links to the shop, in a new tab", () => {
    render(<EntryTitle title="Hario V60 kit" url="https://shop.example.test/v60" />);
    const link = screen.getByRole("link", { name: "Hario V60 kit" });
    expect(link.getAttribute("href")).toBe("https://shop.example.test/v60");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it('is just the name for a wish with no link, like "Socks" (#90): no empty anchor', () => {
    const { container } = render(<EntryTitle title="Socks" url={null} />);
    expect(screen.getByText("Socks")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelectorAll("a")).toHaveLength(0);
  });
});
