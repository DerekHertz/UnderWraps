// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkPreview } from "@/links/preview";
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

  it("has Discard instead of Cancel", async () => {
    const onDiscard = vi.fn();
    renderForm(null, { draft: DRAFT, onDiscard });
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Discard" }));
    expect(onDiscard).toHaveBeenCalled();
  });
});
