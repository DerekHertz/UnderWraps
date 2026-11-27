// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { installDialogPolyfill, setReducedMotion } from "@/test/dom";
import { CLAIMED_BY_ME, claimedBy, OPEN, OWNER } from "./claim";
import { CLOTHS, clothFor } from "./gift";
import { UNWRAP_MS } from "./motion";
import { WrappedTile, type GiftDisplay } from "./WrappedTile";

const socks: GiftDisplay = {
  id: "d4",
  title: "Merino hiking socks, women's M",
  priceCents: 26_00,
  store: "darntough.com",
  note: "Any color but grey",
  url: "https://darntough.com/",
};

const tile = () => screen.getByRole("button", { name: /Merino hiking socks/ });
const user = () => userEvent.setup();
/** The tile's accessible name, as a screen reader computes it, matches `name`. */
const expectName = (name: string | RegExp) =>
  expect(screen.getByRole("button", { name })).toBe(tile());

beforeAll(installDialogPolyfill);
beforeEach(() => setReducedMotion(false));
afterEach(cleanup);
/** Wait out the untie (real timers: Testing Library's async utilities need them). */
const detailAfterUntie = (name?: string) =>
  screen.findByRole("dialog", name ? { name } : {}, { timeout: UNWRAP_MS + 400 });

describe("WrappedTile", () => {
  it("renders as a button with accessible name including title and price", () => {
    render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={OPEN} />);
    expect(tile()).toHaveProperty("type", "button");
    expect(tile().getAttribute("aria-haspopup")).toBe("dialog");
    expectName("Merino hiking socks, women's M $26. A gift on Aunt Dee's list");
  });

  it("Enter key opens detail after the untie plays", async () => {
    render(
      <WrappedTile
        item={socks}
        ownerName="Aunt Dee"
        viewer={OPEN}
        claimSlot={<button type="button">I&apos;ll get this</button>}
      />,
    );
    tile().focus();
    await user().keyboard("{Enter}");

    expect(tile().dataset.state).toBe("untying");
    expect(screen.queryByRole("dialog")).toBeNull();

    const started = performance.now();
    const detail = await detailAfterUntie(socks.title);
    expect(performance.now() - started).toBeGreaterThanOrEqual(UNWRAP_MS - 50);
    expect(within(detail).getByText("$26")).toBeTruthy();
    expect(within(detail).getByText("Any color but grey")).toBeTruthy();
    expect(within(detail).getByText("From Dee")).toBeTruthy();
    expect(within(detail).getByRole("button", { name: "I'll get this" })).toBeTruthy();
    const link = within(detail).getByRole("link", { name: "View product" });
    expect(link.getAttribute("href")).toBe(socks.url);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("Space opens it too, and Esc closes it and returns focus to the tile", async () => {
    render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={OPEN} />);
    tile().focus();
    await user().keyboard(" ");
    await detailAfterUntie();

    await user().keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tile());
    expect(tile().dataset.state).toBe("wrapped");
  });

  it("under reduced motion, no unwrap animation class is applied", async () => {
    setReducedMotion(true);
    render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={OPEN} />);
    const states: string[] = [];
    const observer = new MutationObserver(() => states.push(tile().dataset.state ?? ""));
    observer.observe(tile(), { attributes: true, attributeFilter: ["data-state"] });

    await user().click(tile());

    // The detail is there at once: no timer had to run.
    expect(screen.getByRole("dialog", { name: socks.title })).toBeTruthy();
    observer.disconnect();
    expect(tile().dataset.state).toBe("wrapped");
    expect(states).not.toContain("untying");
    expect(states).not.toContain("untied");
  });

  it("cloth pattern is deterministic per item id", () => {
    const { unmount } = render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={OPEN} />);
    const first = tile().dataset.cloth;
    unmount();
    render(
      <WrappedTile item={{ ...socks, title: "Renamed" }} ownerName="Aunt Dee" viewer={OPEN} />,
    );
    const second = screen.getByRole("button", { name: /Renamed/ }).dataset.cloth;

    expect(first).toBe(clothFor("d4"));
    expect(second).toBe(first);
    // Across many ids, every cloth gets used.
    const used = new Set(Array.from({ length: 60 }, (_, i) => clothFor(`item-${i}`)));
    expect([...used].sort()).toEqual([...CLOTHS].sort());
  });

  it.each([
    [0, "s"],
    [29_99, "s"],
    [30_00, "m"],
    [99_99, "m"],
    [100_00, "l"],
    [1_250_00, "l"],
  ] as const)(
    "tile size class follows price (<30 s, 30-99 m, >=100 l): %i cents -> %s",
    (priceCents, size) => {
      render(<WrappedTile item={{ ...socks, priceCents }} ownerName="Aunt Dee" viewer={OPEN} />);
      expect(tile().dataset.size).toBe(size);
    },
  );

  it("an item without a price is small and its name has no price", () => {
    render(
      <WrappedTile item={{ ...socks, priceCents: null }} ownerName="Aunt Dee" viewer={OPEN} />,
    );
    expect(tile().dataset.size).toBe("s");
    expectName("Merino hiking socks, women's M. A gift on Aunt Dee's list");
  });

  it("claimed by me shows the green chip in the tag and in the name", () => {
    render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={CLAIMED_BY_ME} />);
    expect(within(tile()).getByText("Claimed by you")).toBeTruthy();
    expectName(/^Claimed by you Merino hiking socks/);
    expect(tile().dataset.claim).toBe("mine");
  });

  it("claimed by someone else names them and greys the cloth", () => {
    render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={claimedBy("Grandma Ruth")} />);
    expect(within(tile()).getByText("Ruth is getting it")).toBeTruthy();
    expectName(/^Ruth is getting it Merino hiking socks/);
    // data-claim="other" is what furoshiki.css desaturates.
    expect(tile().dataset.claim).toBe("other");
  });

  it("a bought group gift says who bought it and how many are in, in the tag and the name", () => {
    const group = { open: true, count: 3, imIn: true, names: null };
    render(
      <WrappedTile
        item={socks}
        ownerName="Aunt Dee"
        viewer={claimedBy("Grandma Ruth", { bought: true, group })}
      />,
    );
    expectName(/^Ruth bought it Group gift · 3 in · you're in Merino hiking socks/);
    expect(tile().dataset.bought).toBe("");
  });

  it("a top wish says so on the tag, beside a claim, and in the detail", async () => {
    setReducedMotion(true);
    render(
      <WrappedTile
        item={{ ...socks, priority: true }}
        ownerName="Aunt Dee"
        viewer={CLAIMED_BY_ME}
      />,
    );
    expectName(/^Top wish Claimed by you Merino hiking socks/);

    await user().click(tile());
    const detail = await screen.findByRole("dialog");
    expect(within(detail).getByText("Top wish")).toBeTruthy();
  });

  it("a wish that isn't a top one has no top-wish tag", async () => {
    setReducedMotion(true);
    render(<WrappedTile item={socks} ownerName="Aunt Dee" viewer={OPEN} />);
    expect(tile().textContent).not.toContain("Top wish");
    await user().click(tile());
    expect((await screen.findByRole("dialog")).textContent).not.toContain("Top wish");
  });

  it("owner view renders no claim chip and no desaturation", async () => {
    render(<WrappedTile item={socks} ownerName="Jordan" viewer={OWNER} />);

    expectName("Merino hiking socks, women's M $26. A gift on Jordan's list");
    expect(tile().textContent).not.toMatch(/claimed|getting/i);
    expect(tile().hasAttribute("data-claim")).toBe(false);
    expect(tile().querySelector(".claim-tag")).toBeNull();

    // The detail has no claim area either.
    await user().click(tile());
    const detail = await detailAfterUntie();
    expect(detail.textContent).not.toMatch(/claim|getting|I'll get this/i);
  });

  it("a second gift tapped mid-untie replaces the first: one detail open, focus returns to it", async () => {
    const hario: GiftDisplay = { id: "d2", title: "Hario V60 pour-over kit", priceCents: 34_00 };
    render(
      <>
        <WrappedTile item={socks} ownerName="Aunt Dee" viewer={OPEN} />
        <WrappedTile item={hario} ownerName="Aunt Dee" viewer={OPEN} />
      </>,
    );
    const second = () => screen.getByRole("button", { name: /Hario V60/ });

    await user().click(tile());
    await new Promise((resolve) => setTimeout(resolve, 100));
    await user().click(second());

    expect(tile().dataset.state).toBe("wrapped");
    expect(second().dataset.state).toBe("untying");
    await detailAfterUntie(hario.title);
    // Outlive the first tile's untie too: it must not open a second, stacked dialog.
    await new Promise((resolve) => setTimeout(resolve, UNWRAP_MS));
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
    expect(tile().dataset.state).toBe("wrapped");

    await user().keyboard("{Escape}");

    expect(document.querySelectorAll("dialog[open]")).toHaveLength(0);
    expect(document.activeElement).toBe(second());
  });

  it("the owner variant can't be handed a claim control (type-level)", () => {
    // @ts-expect-error: an owner's tile takes no claimSlot, so claim UI can't leak into it.
    const element = <WrappedTile item={socks} ownerName="Jordan" viewer={OWNER} claimSlot="x" />;
    expect(element).toBeTruthy();
  });
});
