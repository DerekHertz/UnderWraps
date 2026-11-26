// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OPEN } from "./claim";
import { ProductImage } from "./ProductImage";
import { WrappedTile } from "./WrappedTile";

afterEach(cleanup);

const SRC = "https://cdn.example.test/mug.jpg";

describe("ProductImage", () => {
  it("hot-links the picture with no referrer, lazily, in its box", () => {
    const { container } = render(<ProductImage src={SRC} className="size-16" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(SRC);
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.parentElement!.className).toContain("size-16");
  });

  it("shows the fallback, not an empty box, when there is no picture or it breaks", () => {
    const { container, rerender } = render(
      <ProductImage src={null} fallback={<i data-testid="fallback" />} />,
    );
    expect(container.innerHTML).toBe('<i data-testid="fallback"></i>');

    rerender(<ProductImage src={SRC} fallback={<i data-testid="fallback" />} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.innerHTML).toBe('<i data-testid="fallback"></i>');

    // A different link gets its own chance.
    rerender(<ProductImage src={`${SRC}?v=2`} fallback={null} />);
    expect(container.querySelector("img")).not.toBeNull();
  });
});

describe("WrappedTile picture", () => {
  const mug = { id: "m1", title: "Trail mug", priceCents: 2499, imageUrl: SRC };

  it("sits on the tag, out of the tile's accessible name", () => {
    const { container, getByRole } = render(
      <WrappedTile item={mug} ownerName="Ann" viewer={OPEN} />,
    );
    expect(container.querySelector(".tag .t-photo img")).not.toBeNull();
    expect(getByRole("button", { name: "Trail mug $24.99. A gift on Ann's list" })).toBeTruthy();
  });

  it("is gone when broken, leaving the plain furoshiki tag", () => {
    const { container } = render(<WrappedTile item={mug} ownerName="Ann" viewer={OPEN} />);
    fireEvent.error(container.querySelector(".t-photo img")!);
    expect(container.querySelector(".t-photo")).toBeNull();
    const plain = render(
      <WrappedTile item={{ ...mug, imageUrl: undefined }} ownerName="Ann" viewer={OPEN} />,
    );
    expect(container.querySelector(".tag")!.innerHTML).toBe(
      plain.container.querySelector(".tag")!.innerHTML,
    );
  });
});
