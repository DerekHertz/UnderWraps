// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { installDialogPolyfill, setReducedMotion } from "@/test/dom";
import { claimedBy, claimedByMe, type Claim } from "../claim";
import { clothFor, type Cloth } from "../cloth/cloth";
import { OPEN_AFTER_MS } from "../motion";
import { GiverBundle, type GiverWish } from "./GiverBundle";
import { OwnerBundle } from "./OwnerBundle";
import { Pile } from "./Pile";
import { giverWrap, OPEN_WRAP, type GiverWrap } from "./wrap";

const DEE: Cloth = { pattern: "seigaiha", dye: "beni" };
const RUTH: Cloth = { pattern: "kanoko", dye: "fuji" };

const socks: GiverWish = {
  id: "d4",
  title: "Merino hiking socks, women's M",
  priceCents: 26_00,
  imageUrl: null,
  priority: false,
  url: "https://darntough.com/socks",
  store: "darntough.com",
  note: "Any color but grey",
};

const bundle = (name: RegExp = /^Merino hiking socks/) => screen.getByRole("button", { name });
const item = () => bundle().closest("li")!;
const user = () => userEvent.setup();
/** Wait out the untie (real timers: Testing Library's async utilities need them). */
const openedAfterUntie = (name?: string) =>
  screen.findByRole("dialog", name ? { name } : {}, { timeout: OPEN_AFTER_MS + 400 });

function giver(wrap: GiverWrap = OPEN_WRAP, wish: GiverWish = socks) {
  return (
    <Pile label="Aunt Dee's wishes" cloth={DEE}>
      <GiverBundle
        wish={wish}
        wrap={wrap}
        ownerCloth={DEE}
        ownerName="Aunt Dee"
        actions={<button type="button">I&apos;ll get this</button>}
      />
    </Pile>
  );
}

const wrapOf = (claim: Claim) => giverWrap(claim, RUTH);

beforeAll(installDialogPolyfill);
beforeEach(() => setReducedMotion(false));
afterEach(cleanup);

describe("GiverBundle", () => {
  it("is a button named for the wish, its state and what a tap does", () => {
    render(giver());
    expect(bundle()).toHaveProperty("type", "button");
    expect(bundle().getAttribute("aria-haspopup")).toBe("dialog");
    expect(bundle().getAttribute("aria-label")).toBe(
      "Merino hiking socks, women's M, $26. Open. Untie to see details.",
    );
    // The title and price sit under the bundle, on the page.
    expect(within(item()).getByRole("heading", { level: 2 }).textContent).toBe(socks.title);
    expect(item().querySelector(".price")!.textContent).toBe("$26");
  });

  it("unties on Enter, then opens the wish with its actions after OPEN_AFTER_MS", async () => {
    render(giver());
    bundle().focus();
    await user().keyboard("{Enter}");

    expect(item().dataset.state).toBe("untying");
    expect(screen.queryByRole("dialog")).toBeNull();

    const started = performance.now();
    const opened = await openedAfterUntie(socks.title);
    expect(performance.now() - started).toBeGreaterThanOrEqual(OPEN_AFTER_MS - 50);
    expect(opened.className).toContain("sheet-panel");
    expect(item().dataset.state).toBe("untied");
    expect(within(opened).getByText("$26")).toBeTruthy();
    expect(within(opened).getByText("Any color but grey")).toBeTruthy();
    expect(within(opened).getByText("Dee says")).toBeTruthy();
    expect(within(opened).getByRole("button", { name: "I'll get this" })).toBeTruthy();
    const store = within(opened).getByRole("link", { name: "darntough.com" });
    expect(store.getAttribute("href")).toBe(socks.url);
    expect(store.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it('a wish with no link, like "Socks" (#90), opens with no shop link and no empty anchor', async () => {
    render(giver(OPEN_WRAP, { ...socks, url: null }));
    await user().click(bundle());
    const opened = await openedAfterUntie(socks.title);
    expect(within(opened).getByText("$26")).toBeTruthy();
    expect(within(opened).getByRole("button", { name: "I'll get this" })).toBeTruthy();
    expect(within(opened).queryByRole("link")).toBeNull();
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });

  it("Space opens it too; Esc closes it, ties it back up and returns focus to it", async () => {
    render(giver());
    bundle().focus();
    await user().keyboard(" ");
    await openedAfterUntie();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));

    await user().keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(bundle());
    expect(item().dataset.state).toBe("tied");
  });

  it("an untie the route was hidden during doesn't resume when it comes back", async () => {
    // Next keeps a route it navigated away from in a hidden <Activity> and shows it again on Back.
    const page = (mode: "visible" | "hidden") => <Activity mode={mode}>{giver()}</Activity>;
    const { rerender } = render(page("visible"));
    await user().click(bundle());
    expect(item().dataset.state).toBe("untying");

    rerender(page("hidden"));
    await new Promise((resolve) => setTimeout(resolve, OPEN_AFTER_MS + 150));
    rerender(page("visible"));
    await new Promise((resolve) => setTimeout(resolve, OPEN_AFTER_MS + 150));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(item().dataset.state).toBe("tied");
  });

  it("under reduced motion the wish just appears and the bundle never unties", async () => {
    setReducedMotion(true);
    render(giver());
    const states: string[] = [];
    const observer = new MutationObserver(() => states.push(item().dataset.state ?? ""));
    observer.observe(item(), { attributes: true, attributeFilter: ["data-state"] });

    await user().click(bundle());

    expect(screen.getByRole("dialog", { name: socks.title })).toBeTruthy();
    observer.disconnect();
    expect(item().dataset.state).toBe("tied");
    expect(states).toEqual([]);
  });

  it("an open wish is in the owner's cloth, with no flap and no chip", () => {
    render(giver());
    expect(item().dataset.form).toBe("open");
    expect(bundle().dataset.cloth).toBe("seigaiha-beni");
    expect(item().querySelector(".flap, [data-chip]")).toBeNull();
    // The pile already wears the owner's cloth; the bundle paints nothing of its own.
    expect(item().getAttribute("style")).toBeNull();
  });

  it.each([
    ["claimed by you", claimedByMe().claim, "claimed", "Yours", true],
    ["claimed by someone else", claimedBy("Grandma Ruth").claim, "claimed", "Ruth has it", false],
    [
      "a group gift you organize",
      claimedByMe({ group: { open: true, count: 3, imIn: true, names: null } }).claim,
      "chip-in",
      "You + 2 chipping in",
      true,
    ],
    [
      "a group gift you're in",
      claimedBy("Ruth Castellano", { group: { open: true, count: 2, imIn: true, names: null } })
        .claim,
      "chip-in",
      "You + 1 chipping in",
      true,
    ],
    [
      "someone else's group gift",
      claimedBy("Ruth Castellano", { group: { open: true, count: 3, imIn: false, names: null } })
        .claim,
      "chip-in",
      "Ruth + 2 chipping in",
      false,
    ],
    [
      "a group gift nobody has joined yet",
      claimedBy("Ruth Castellano", { group: { open: true, count: 1, imIn: false, names: null } })
        .claim,
      "chip-in",
      "Ruth · open to chip in",
      false,
    ],
    ["bought by you", claimedByMe({ bought: true }).claim, "bought", "Yours · bought", true],
    [
      "bought by someone else",
      claimedBy("Ruth", { bought: true }).claim,
      "bought",
      "Ruth · bought",
      false,
    ],
  ] as const)("%s: its own form and a chip that says so", (_case, claim, form, chip, mine) => {
    render(giver(wrapOf(claim)));
    expect(item().dataset.form).toBe(form);
    const chipEl = item().querySelector<HTMLElement>("[data-chip]")!;
    expect(chipEl.textContent).toBe(chip);
    expect(chipEl.hasAttribute("data-mine")).toBe(mine);
    // In the claimer's cloth, and the chip's words are in the name too.
    expect(bundle().dataset.cloth).toBe("kanoko-fuji");
    expect(item().getAttribute("style")).toContain("--cloth-bg");
    expect(bundle().getAttribute("aria-label")).toBe(
      `Merino hiking socks, women's M, $26. ${chip}. Untie to see details.`,
    );
    expect(item().querySelectorAll(".flap")).toHaveLength(form === "bought" ? 0 : 2);
    expect(item().querySelector(".cover")).toEqual(form === "bought" ? expect.anything() : null);
  });

  it("a top wish says so under the bundle, in its name and in the opened wish", async () => {
    setReducedMotion(true);
    render(giver(wrapOf(claimedByMe().claim), { ...socks, priority: true }));
    expect(within(item()).getByText("Top wish")).toBeTruthy();
    expect(bundle().getAttribute("aria-label")).toBe(
      "Merino hiking socks, women's M, $26. Top wish. Yours. Untie to see details.",
    );
    await user().click(bundle());
    expect(within(await screen.findByRole("dialog")).getByText("Dee’s top wish")).toBeTruthy();
  });

  it("a wish without a price has none in its name; without a picture it shows a plain window", () => {
    render(giver(OPEN_WRAP, { ...socks, priceCents: null }));
    expect(bundle().getAttribute("aria-label")).toBe(
      "Merino hiking socks, women's M. Open. Untie to see details.",
    );
    expect(item().querySelector(".photo.none")).not.toBeNull();
    expect(item().querySelector(".price")).toBeNull();
  });

  it("shows the product picture in the window, and the plain window when it breaks", () => {
    render(giver(OPEN_WRAP, { ...socks, imageUrl: "https://cdn.example.test/socks.jpg" }));
    const img = item().querySelector(".photo img")!;
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    fireEvent.error(img);
    expect(item().querySelector(".photo img")).toBeNull();
    expect(item().querySelector(".photo.none")).not.toBeNull();
  });

  it("a second bundle tapped mid-untie replaces the first: one wish open, focus returns to it", async () => {
    const hario: GiverWish = { ...socks, id: "d2", title: "Hario V60 pour-over kit", note: null };
    render(
      <Pile label="Aunt Dee's wishes" cloth={DEE}>
        <GiverBundle
          wish={socks}
          wrap={OPEN_WRAP}
          ownerCloth={DEE}
          ownerName="Dee"
          actions={null}
        />
        <GiverBundle
          wish={hario}
          wrap={OPEN_WRAP}
          ownerCloth={DEE}
          ownerName="Dee"
          actions={null}
        />
      </Pile>,
    );
    const second = () => bundle(/^Hario V60/);

    await user().click(bundle());
    await new Promise((resolve) => setTimeout(resolve, 100));
    await user().click(second());

    expect(item().dataset.state).toBe("tied");
    expect(second().closest("li")!.dataset.state).toBe("untying");
    await openedAfterUntie(hario.title);
    await new Promise((resolve) => setTimeout(resolve, OPEN_AFTER_MS));
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);

    await user().keyboard("{Escape}");
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(0);
    expect(document.activeElement).toBe(second());
  });
});

describe("OwnerBundle", () => {
  const mine = {
    id: "j1",
    title: "AeroPress Go",
    priceCents: 39_95,
    imageUrl: null,
    priority: true,
  };

  it("is open, in the owner's cloth, with no chip, and a tap asks the editor to open it", async () => {
    let opened = 0;
    const { rerender } = render(
      <Pile label="My wishes" cloth={DEE}>
        <OwnerBundle wish={mine} cloth={DEE} state="tied" onOpen={() => opened++} />
      </Pile>,
    );
    const button = screen.getByRole("button", { name: /^AeroPress Go/ });
    const li = button.closest("li")!;
    expect(button.getAttribute("aria-label")).toBe("AeroPress Go, $39.95. Top wish. Open to edit.");
    expect(li.dataset.form).toBe("open");
    expect(li.querySelector(".flap, [data-chip], .cover")).toBeNull();

    await user().click(button);
    expect(opened).toBe(1);
    // The untie and its timing belong to the editor (src/app/my-list/MyListEditor.test.tsx).
    rerender(
      <Pile label="My wishes" cloth={DEE}>
        <OwnerBundle wish={mine} cloth={DEE} state="untying" onOpen={() => opened++} />
      </Pile>,
    );
    expect(li.dataset.state).toBe("untying");
  });

  it("can't be handed a giver's wish or a wrap (type-level)", () => {
    const withClaim = { ...mine, claim: null };
    const element = (
      <>
        {/* @ts-expect-error: an owner's bundle takes no wrap, so no claim can reach it. */}
        <OwnerBundle wish={mine} cloth={DEE} state="tied" onOpen={() => {}} wrap={OPEN_WRAP} />
        {/* @ts-expect-error: nor a wish that carries a claim key. */}
        <OwnerBundle wish={withClaim} cloth={DEE} state="tied" onOpen={() => {}} />
      </>
    );
    expect(element).toBeTruthy();
  });
});

describe("person cloths", () => {
  it("a bundle's cloth is its claimer's, the same one their own bundle wears", () => {
    expect(giverWrap(claimedBy("Ruth").claim, clothFor("ruth-id"))).toMatchObject({
      cloth: clothFor("ruth-id"),
    });
  });
});
