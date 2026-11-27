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
vi.mock("@/items/actions", () => ({ saveItem: vi.fn() }));

const MUG: LinkPreview = {
  title: "Enamel trail mug",
  priceCents: 2499,
  imageUrl: "https://cdn.example.test/mug.jpg",
};
const LINK = "https://shop.example.test/mug";

beforeEach(() => previewLink.mockReset());
afterEach(cleanup);

function renderForm(item: Parameters<typeof ItemForm>[0]["item"] = null) {
  render(<ItemForm item={item} words={listWords()} titleId="t" onDone={() => {}} />);
  const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);
  return {
    link: field(/Product link/),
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
    await vi.waitFor(() => expect(form.status().textContent).toMatch(/Filled in from the link/));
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
    await vi.waitFor(() => expect(form.status().textContent).toMatch(/Filled in from the link/));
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
