// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem } from "@/items/store";
import type { Kid } from "@/kids/store";
import type { LinkPreview } from "@/links/preview";
import { clothBackground, type Cloth } from "@/ui/cloth/cloth";
import { ItemForm } from "./ItemForm";
import { listWords } from "./listWords";

// Link autofill in the wish editor. The server action is replaced: these tests are about which
// fields get filled, never how the page is fetched (src/links).
const previewLink = vi.fn<(url: unknown) => Promise<LinkPreview>>();
vi.mock("@/links/actions", () => ({ previewLink: (url: unknown) => previewLink(url) }));
const saveItem = vi.fn();
const approveDraft = vi.fn();
vi.mock("@/items/actions", () => ({ saveItem: (...args: unknown[]) => saveItem(...args) }));
vi.mock("@/drafts/actions", () => ({
  approveDraft: (...args: unknown[]) => approveDraft(...args),
}));

const MUG: LinkPreview = {
  title: "Enamel trail mug",
  priceCents: 2499,
  imageUrl: "https://cdn.example.test/mug.jpg",
};
const LINK = "https://shop.example.test/mug";

beforeEach(() => {
  previewLink.mockReset();
  saveItem.mockReset();
  approveDraft.mockReset();
});
afterEach(cleanup);

type FormProps = Parameters<typeof ItemForm>[0];

function renderForm(item: FormProps["item"] = null, extra: Partial<FormProps> = {}) {
  render(<ItemForm item={item} words={listWords()} titleId="t" onDone={() => {}} {...extra} />);
  const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);
  return {
    link: field(/product link/i),
    title: field(/What is it/),
    price: field(/Price/),
    image: field(/Picture link/),
    status: () => screen.getByTestId("link-lookup"),
  };
}

async function paste(input: HTMLInputElement, text: string) {
  const user = userEvent.setup();
  await user.click(input);
  await user.paste(text);
}

describe("link autofill", () => {
  it("fills the empty name, price and picture from a pasted link", async () => {
    previewLink.mockResolvedValue(MUG);
    const form = renderForm();
    await paste(form.link, LINK);
    await vi.waitFor(() =>
      expect(form.status().textContent).toMatch(
        /Found it on shop\.example\.test\. Fix anything that looks off\./,
      ),
    );
    expect(previewLink).toHaveBeenCalledWith(LINK);
    expect(form.title.value).toBe("Enamel trail mug");
    expect(form.price.value).toBe("24.99");
    expect(form.image.value).toBe(MUG.imageUrl);
  });

  it("never overwrites what the user typed, before or during the lookup", async () => {
    let answer!: (preview: LinkPreview) => void;
    previewLink.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const form = renderForm();
    const user = userEvent.setup();
    await user.type(form.title, "Mug for Dad");
    await paste(form.link, LINK);
    expect(form.status().textContent).toBe("Looking up that link…");
    await user.type(form.price, "30");
    await act(async () => answer(MUG));
    expect(form.title.value).toBe("Mug for Dad");
    expect(form.price.value).toBe("30");
    expect(form.image.value).toBe(MUG.imageUrl);
  });

  it("drops a lookup's answer when the link changed while it was pending", async () => {
    const KITE = "https://shop.example.test/kite";
    let answerMug!: (preview: LinkPreview) => void;
    previewLink.mockImplementation((url) =>
      url === LINK
        ? new Promise((resolve) => (answerMug = resolve))
        : Promise.resolve({ title: "Delta kite", priceCents: 4000 }),
    );
    const form = renderForm();
    const user = userEvent.setup();
    await paste(form.link, LINK);
    expect(form.status().textContent).toBe("Looking up that link…");
    await user.clear(form.link);
    await user.type(form.link, KITE);
    await act(async () => answerMug(MUG));
    expect([form.title.value, form.price.value, form.image.value]).toEqual(["", "", ""]);

    await user.tab();
    await vi.waitFor(() =>
      expect(form.status().textContent).toMatch(
        /Found it on shop\.example\.test\. Fix anything that looks off\./,
      ),
    );
    expect(previewLink).toHaveBeenLastCalledWith(KITE);
    expect([form.title.value, form.price.value, form.image.value]).toEqual([
      "Delta kite",
      "40",
      "",
    ]);
  });

  it("says so when the link has nothing to give, and leaves the fields alone", async () => {
    previewLink.mockResolvedValue({});
    const form = renderForm();
    await paste(form.link, LINK);
    await vi.waitFor(() => expect(form.status().textContent).toMatch(/Couldn't read details/));
    expect([form.title.value, form.price.value, form.image.value]).toEqual(["", "", ""]);
  });

  it("looks a link up once, and not at all when every field is filled or the link is junk", async () => {
    previewLink.mockResolvedValue({});
    const form = renderForm();
    const user = userEvent.setup();
    await paste(form.link, "not a link");
    await user.tab();
    expect(previewLink).not.toHaveBeenCalled();

    await user.clear(form.link);
    await paste(form.link, LINK);
    await user.tab();
    await vi.waitFor(() => expect(previewLink).toHaveBeenCalledTimes(1));

    await user.type(form.title, "Mug");
    await user.type(form.price, "5");
    await user.type(form.image, "https://cdn.example.test/x.jpg");
    await user.clear(form.link);
    await paste(form.link, "https://shop.example.test/other");
    await user.tab();
    expect(previewLink).toHaveBeenCalledTimes(1);
  });

  it("Fetch looks the same link up again after a lookup found nothing; leaving it doesn't", async () => {
    previewLink.mockResolvedValueOnce({}).mockResolvedValueOnce(MUG);
    const form = renderForm();
    const user = userEvent.setup();
    await paste(form.link, LINK);
    await vi.waitFor(() => expect(form.status().textContent).toMatch(/Couldn't read details/));
    // Leaving the field is no ask to try again.
    await user.tab();
    expect(previewLink).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Fetch" }));
    await vi.waitFor(() =>
      expect(form.status().textContent).toMatch(/Found it on shop\.example\.test/),
    );
    expect(previewLink).toHaveBeenCalledTimes(2);
    expect(previewLink).toHaveBeenLastCalledWith(LINK);
    expect([form.title.value, form.price.value, form.image.value]).toEqual([
      MUG.title,
      "24.99",
      MUG.imageUrl,
    ]);
  });

  it("doesn't look up an existing wish's saved link again", async () => {
    previewLink.mockResolvedValue(MUG);
    const form = renderForm({
      id: "00000000-0000-4000-8000-000000000001" as never,
      title: "Mug",
      url: LINK,
      priceCents: null,
      note: null,
      imageUrl: null,
      priority: false,
    });
    await userEvent.setup().click(form.link);
    await userEvent.setup().tab();
    expect(previewLink).not.toHaveBeenCalled();
  });
});

describe("a shared link (#59)", () => {
  it("is filled in and looked up as soon as the form opens", async () => {
    previewLink.mockResolvedValue(MUG);
    const form = renderForm(null, { startLink: LINK });
    expect(form.link.value).toBe(LINK);
    await vi.waitFor(() =>
      expect(form.status().textContent).toMatch(
        /Found it on shop\.example\.test\. Fix anything that looks off\./,
      ),
    );
    expect(previewLink).toHaveBeenCalledTimes(1);
    expect(previewLink).toHaveBeenCalledWith(LINK);
    expect([form.title.value, form.price.value, form.image.value]).toEqual([
      MUG.title,
      "24.99",
      MUG.imageUrl,
    ]);
    // The note and "Top wish" are there to fill in before saving.
    expect(screen.getByLabelText(/Note for givers/)).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Top wish" })).toBeTruthy();
  });

  it("shows why when the share had no usable link, and looks nothing up", async () => {
    const form = renderForm(null, { notice: "That share didn't include a web link." });
    expect(screen.getByRole("alert").textContent).toBe("That share didn't include a web link.");
    expect(form.link.value).toBe("");
    expect(previewLink).not.toHaveBeenCalled();
  });
});

describe("an imported draft (#59)", () => {
  const DRAFT = {
    id: "00000000-0000-4000-8000-0000000000d1" as never,
    url: LINK,
    title: "Enamel trail mug",
    priceCents: 2499,
    imageUrl: MUG.imageUrl!,
    lookup: "filled" as const,
  };

  it("is the single-wish editor, filled from its lookup, approved through approveDraft", async () => {
    approveDraft.mockResolvedValue({ status: "saved" });
    const onDone = vi.fn();
    const form = renderForm(null, { draft: DRAFT, onDone });
    expect([form.link.value, form.title.value, form.price.value, form.image.value]).toEqual([
      LINK,
      "Enamel trail mug",
      "24.99",
      MUG.imageUrl,
    ]);
    expect(form.status().textContent).toBe(
      "Found it on shop.example.test. Fix anything that looks off.",
    );
    const user = userEvent.setup();
    // Leaving the already-looked-up link doesn't look it up again.
    await user.click(form.link);
    await user.tab();
    expect(previewLink).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Note for givers/), "Blue, please");
    await user.click(screen.getByRole("checkbox", { name: "Top wish" }));
    await user.click(screen.getByRole("button", { name: "Add to my list" }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(saveItem).not.toHaveBeenCalled();
    const sent = approveDraft.mock.calls[0][1] as FormData;
    expect(Object.fromEntries(sent)).toEqual({
      draftId: DRAFT.id,
      url: LINK,
      title: "Enamel trail mug",
      price: "24.99",
      image: MUG.imageUrl,
      note: "Blue, please",
      priority: "on",
    });
  });

  it("checks the fields before approving, like any wish", async () => {
    const form = renderForm(null, {
      draft: { ...DRAFT, title: null, priceCents: null, imageUrl: null, lookup: "nothing" },
    });
    expect(form.status().textContent).toMatch(/Couldn't read details/);
    await userEvent.setup().click(screen.getByRole("button", { name: "Add to my list" }));
    expect(screen.getByText("Say what it is.")).toBeTruthy();
    expect(approveDraft).not.toHaveBeenCalled();
  });

  it("still needs its link: a wish may have none (#90), a draft can't", async () => {
    const form = renderForm(null, { draft: DRAFT });
    expect(screen.getByLabelText("Product link")).toBe(form.link);
    const user = userEvent.setup();
    await user.clear(form.link);
    await user.click(screen.getByRole("button", { name: "Add to my list" }));
    expect(screen.getByText("Paste a link to the product.")).toBeTruthy();
    expect(approveDraft).not.toHaveBeenCalled();
  });

  it("has Discard instead of Cancel", async () => {
    const onDiscard = vi.fn();
    renderForm(null, { draft: DRAFT, onDiscard });
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Discard" }));
    expect(onDiscard).toHaveBeenCalled();
  });
});

describe("the preview of how givers will see it", () => {
  // DESIGN.md: "The owner view uses the Open form for every wish, always." The preview in the
  // new-wish and edit sheet is the owner's own bundle, so it must say nothing of a claim, even if
  // a wish handed to the form somehow carried one.
  const CLOTH: Cloth = { pattern: "seigaiha", dye: "beni" };
  const KID: Kid = { id: "00000000-0000-4000-8000-0000000000a1" as never, displayName: "Robin" };
  const WISH: EditorItem = {
    id: "00000000-0000-4000-8000-000000000002" as never,
    title: "Hario V60 kit",
    url: LINK,
    priceCents: 3400,
    note: null,
    imageUrl: null,
    priority: false,
  };
  // What a giver's view of the same wish adds: bought by Ben as a group gift. No owner page has it.
  const CLAIMED = {
    ...WISH,
    claim: { status: "theirs", claimerName: "Ben Okafor", bought: true, group: { count: 2 } },
    wrap: { form: "bought", chip: "Ben · bought", mine: false },
    bought: true,
    group: { count: 2, imIn: false },
    claimerName: "Ben Okafor",
  } as unknown as EditorItem;

  function preview() {
    const aside = document.querySelector<HTMLElement>(".wish-preview");
    if (!aside) throw new Error("no preview");
    return aside;
  }

  it.each([
    ["an adult's own list", undefined],
    ["a managed kid's list", KID],
  ])("on %s, is the Open form in the owner's cloth with nothing from a claim", async (_, kid) => {
    renderForm(CLAIMED, { kid, cloth: CLOTH });
    const aside = preview();
    // A picture, not a control: no Tab stop, nothing read out.
    expect(aside.hasAttribute("inert")).toBe(true);
    expect(aside.getAttribute("aria-hidden")).toBe("true");

    const items = aside.querySelectorAll<HTMLElement>("li[data-wish]");
    expect(items).toHaveLength(1);
    const li = items[0];
    expect(li.dataset.form).toBe("open");
    expect(li.dataset.state).toBe("tied");
    // In the owner's cloth, which the pile wears; the bundle paints none of its own.
    expect(li.querySelector<HTMLElement>(".wrap")!.dataset.cloth).toBe("seigaiha-beni");
    expect(li.getAttribute("style")).toBeNull();
    expect(aside.querySelector<HTMLElement>(".pile")!.style.getPropertyValue("--cloth-bg")).toBe(
      clothBackground(CLOTH),
    );
    // No chip, no flap, no cover, no peek: nothing says it is spoken for or bought.
    expect(li.querySelector("[data-chip], .flaps, .flap, .cover, .peek, .closed")).toBeNull();
    // Only the form's own fields: its title and price, and no Top wish (the box is unchecked).
    expect(li.querySelector(".wt")!.textContent).toBe("Hario V60 kit");
    expect(li.querySelector(".meta")!.textContent).toBe("$34");
    expect(li.querySelector(".topwish")).toBeNull();
    expect(aside.textContent).not.toMatch(/Ben|bought|chip/i);
    expect(li.querySelector(".wrap")!.getAttribute("aria-label")).toBe(
      "Hario V60 kit, $34. Open to edit.",
    );

    // The star follows the Top wish box, and only it.
    const user = userEvent.setup();
    const top = screen.getByRole("checkbox", { name: "Top wish" });
    await user.click(top);
    expect(li.querySelector(".topwish")).not.toBeNull();
    await user.click(top);
    expect(li.querySelector(".topwish")).toBeNull();
    expect(li.dataset.form).toBe("open");
  });
});

describe('a wish with no link, like "Socks" (#90)', () => {
  it("reads as optional, looks nothing up, and saves with only a title", async () => {
    saveItem.mockResolvedValue({ status: "saved" });
    const onDone = vi.fn();
    const form = renderForm(null, { onDone });
    expect(screen.getByLabelText("Paste a product link optional")).toBe(form.link);
    const user = userEvent.setup();
    await user.click(form.link);
    await user.click(screen.getByRole("button", { name: "Fetch" }));
    await user.type(form.title, "Socks");
    await user.click(screen.getByRole("button", { name: "Add to my list" }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(previewLink).not.toHaveBeenCalled();
    expect(form.status().dataset.state).toBe("idle");
    const sent = saveItem.mock.calls[0][1] as FormData;
    expect(Object.fromEntries(sent)).toEqual({
      url: "",
      title: "Socks",
      price: "",
      image: "",
      note: "",
    });
  });

  it("an edit of a wish with no link starts empty and saves without one", async () => {
    saveItem.mockResolvedValue({ status: "saved" });
    const SOCKS: EditorItem = {
      id: "00000000-0000-4000-8000-0000000000a3" as never,
      title: "Socks",
      url: null,
      priceCents: null,
      note: null,
      imageUrl: null,
      priority: false,
    };
    const form = renderForm(SOCKS);
    expect(screen.getByLabelText("Product link optional")).toBe(form.link);
    expect(form.link.value).toBe("");
    await userEvent.setup().click(screen.getByRole("button", { name: "Save changes" }));
    await vi.waitFor(() => expect(saveItem).toHaveBeenCalled());
    expect((saveItem.mock.calls[0][1] as FormData).get("url")).toBe("");
    expect(previewLink).not.toHaveBeenCalled();
  });
});
