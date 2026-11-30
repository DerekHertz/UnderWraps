// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ItemId } from "@/db/ids";
import type { EditorItem } from "@/items/store";
import type { Cloth } from "@/ui/cloth/cloth";
import { OPEN_AFTER_MS } from "@/ui/motion";
import { installDialogPolyfill, setReducedMotion } from "@/test/dom";
import { MyListEditor } from "./MyListEditor";

// The owner's untie (#71): the editor owns its timer, so anything opened before it fires cancels it.
// The server actions are never reached here.
vi.mock("@/items/actions", () => ({ saveItem: vi.fn(), removeItem: vi.fn() }));
vi.mock("@/drafts/actions", () => ({ approveDraft: vi.fn() }));
vi.mock("@/links/actions", () => ({ previewLink: vi.fn() }));

const CLOTH: Cloth = { pattern: "seigaiha", dye: "beni" };
const wish = (id: string, title: string): EditorItem => ({
  id: id as ItemId,
  title,
  url: `https://shop.example.test/${id}`,
  priceCents: 20_00,
  note: null,
  imageUrl: null,
  priority: false,
});
const SWEATER = wish("w1", "Everlane Alpaca Crew, Oat");
const MUG = wish("w2", "Enamel trail mug");

const user = () => userEvent.setup();
const bundle = (title: string) => screen.getByRole("button", { name: new RegExp(`^${title}`) });
const stateOf = (title: string) => bundle(title).closest("li")!.dataset.state;
/** Longer than the untie, so a timer that wasn't cancelled has fired. */
const pastUntie = () => new Promise((resolve) => setTimeout(resolve, OPEN_AFTER_MS + 150));

beforeAll(installDialogPolyfill);
beforeEach(() => setReducedMotion(false));
afterEach(cleanup);

describe("MyListEditor untie", () => {
  it("unties a wish, then opens it to edit after OPEN_AFTER_MS", async () => {
    render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
    await user().click(bundle(SWEATER.title));
    expect(stateOf(SWEATER.title)).toBe("untying");
    expect(screen.queryByRole("dialog")).toBeNull();

    const sheet = await screen.findByRole("dialog", {}, { timeout: OPEN_AFTER_MS + 400 });
    expect(sheet.querySelector("h2")!.textContent).toBe("Edit wish");
    expect(screen.getByLabelText<HTMLInputElement>("What is it?").value).toBe(SWEATER.title);
    expect(stateOf(SWEATER.title)).toBe("untied");
  });

  it("Add a wish pressed mid-untie cancels it: the new draft stays, the wish ties back up", async () => {
    render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
    await user().click(bundle(SWEATER.title));
    expect(stateOf(SWEATER.title)).toBe("untying");
    await user().click(screen.getByRole("button", { name: "Add a wish" }));
    await user().type(screen.getByLabelText("What is it?"), "A new draft");

    await pastUntie();
    const sheet = screen.getByRole("dialog");
    expect(sheet.querySelector("h2")!.textContent).toBe("Add a wish");
    expect(screen.getByLabelText<HTMLInputElement>("What is it?").value).toBe("A new draft");
    expect(stateOf(SWEATER.title)).toBe("tied");
  });

  it("a second wish tapped mid-untie replaces the first: only the last one opens", async () => {
    render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
    await user().click(bundle(SWEATER.title));
    await user().click(bundle(MUG.title));
    expect(stateOf(SWEATER.title)).toBe("tied");
    expect(stateOf(MUG.title)).toBe("untying");

    await screen.findByRole("dialog", {}, { timeout: OPEN_AFTER_MS + 400 });
    await pastUntie();
    expect(screen.getByLabelText<HTMLInputElement>("What is it?").value).toBe(MUG.title);
    expect(stateOf(SWEATER.title)).toBe("tied");
    expect(stateOf(MUG.title)).toBe("untied");
  });

  it("an untie the route was hidden during doesn't resume when it comes back", async () => {
    // Next keeps a route it navigated away from in a hidden <Activity> (Cache Components) and shows
    // it again on Back, with its state.
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />
      </Activity>
    );
    const { rerender } = render(page("visible"));
    await user().click(bundle(SWEATER.title));
    expect(stateOf(SWEATER.title)).toBe("untying");

    rerender(page("hidden"));
    await pastUntie();
    rerender(page("visible"));
    await pastUntie();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(stateOf(SWEATER.title)).toBe("tied");
  });

  /** A link outside the editor; jsdom can't navigate, so its click goes nowhere. */
  function linkOut(attrs: Record<string, string> = {}) {
    const link = document.createElement("a");
    link.href = "/my-list/import";
    link.textContent = "Elsewhere";
    for (const [name, value] of Object.entries(attrs)) link.setAttribute(name, value);
    link.addEventListener("click", (event) => event.preventDefault());
    document.body.append(link);
    return link;
  }

  it("following a link mid-untie gives it up: the wish ties back up, no sheet opens", async () => {
    const link = linkOut();
    try {
      render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
      const u = user();
      await u.click(bundle(SWEATER.title));
      await u.click(link);
      await pastUntie();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(stateOf(SWEATER.title)).toBe("tied");
    } finally {
      link.remove();
    }
  });

  it.each([
    ["Ctrl", "{Control>}", "{/Control}"],
    ["Meta", "{Meta>}", "{/Meta}"],
    ["Shift", "{Shift>}", "{/Shift}"],
  ])(
    "%s-clicking a link mid-untie opens it elsewhere: the wish still opens here",
    async (_, hold, release) => {
      const link = linkOut();
      try {
        render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
        const u = user();
        await u.click(bundle(SWEATER.title));
        await u.keyboard(hold);
        await u.click(link);
        await u.keyboard(release);
        const sheet = await screen.findByRole("dialog", {}, { timeout: OPEN_AFTER_MS + 400 });
        expect(sheet.querySelector("h2")!.textContent).toBe("Edit wish");
      } finally {
        link.remove();
      }
    },
  );

  it('a target="_blank" link clicked mid-untie opens elsewhere: the wish still opens here', async () => {
    const link = linkOut({ target: "_blank" });
    try {
      render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
      const u = user();
      await u.click(bundle(SWEATER.title));
      await u.click(link);
      const sheet = await screen.findByRole("dialog", {}, { timeout: OPEN_AFTER_MS + 400 });
      expect(sheet.querySelector("h2")!.textContent).toBe("Edit wish");
    } finally {
      link.remove();
    }
  });

  it("opens at once under reduced motion", async () => {
    setReducedMotion(true);
    render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
    await user().click(bundle(SWEATER.title));
    expect(screen.getByRole("dialog").querySelector("h2")!.textContent).toBe("Edit wish");
  });
});

describe("where the sheet puts focus first (#85)", () => {
  beforeEach(() => setReducedMotion(true));

  it("editing a wish starts at What is it?, not at the end of its link", async () => {
    render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
    await user().click(bundle(SWEATER.title));
    expect(screen.getByRole("dialog").querySelector("h2")!.textContent).toBe("Edit wish");
    expect(document.activeElement).toBe(screen.getByLabelText("What is it?"));
  });

  it("adding a wish still starts at its link", async () => {
    render(<MyListEditor items={[SWEATER, MUG]} cloth={CLOTH} />);
    await user().click(screen.getByRole("button", { name: "Add a wish" }));
    expect(screen.getByRole("dialog").querySelector("h2")!.textContent).toBe("Add a wish");
    expect(document.activeElement).toBe(screen.getByLabelText("Paste a product link optional"));
  });
});

describe('a wish with no link, like "Socks" (#90)', () => {
  beforeEach(() => setReducedMotion(true));
  const SOCKS: EditorItem = { ...wish("w3", "Socks"), url: null, priceCents: null };

  it("sits on the owner's pile and opens to edit with an empty, optional link and no empty anchor", async () => {
    render(<MyListEditor items={[SWEATER, SOCKS]} cloth={CLOTH} />);
    const empty = () => document.querySelectorAll("a:not([href]), a[href='']");
    expect(empty()).toHaveLength(0);
    await user().click(bundle("Socks"));
    const sheet = screen.getByRole("dialog");
    expect(sheet.querySelector("h2")!.textContent).toBe("Edit wish");
    expect(screen.getByLabelText<HTMLInputElement>("What is it?").value).toBe("Socks");
    expect(screen.getByLabelText<HTMLInputElement>("Product link optional").value).toBe("");
    expect(empty()).toHaveLength(0);
  });
});
