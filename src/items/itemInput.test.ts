import { describe, expect, it } from "vitest";
import {
  draftItemInput,
  itemFieldErrors,
  itemInput,
  NOTE_MAX,
  priceFieldText,
  type ItemFormValues,
} from "./input";

const BASE: ItemFormValues = {
  title: "Hydro Flask 32 oz",
  url: "https://www.rei.com/product/218439/hydro-flask",
  price: "",
  note: "",
  image: "",
  priority: false,
};

function parse(fields: Partial<ItemFormValues>) {
  return itemInput.safeParse({ ...BASE, ...fields });
}

function errorsFor(fields: Partial<ItemFormValues>) {
  const result = parse(fields);
  expect(result.success).toBe(false);
  return result.success ? {} : itemFieldErrors(result.error);
}

describe("itemInput", () => {
  it("accepts https URL", () => {
    expect(parse({ url: "https://www.rei.com/product/218439?color=Agave" }).data?.url).toBe(
      "https://www.rei.com/product/218439?color=Agave",
    );
    // Normalized: trimmed, host lowercased, a bare domain gets https://, http stays http.
    expect(parse({ url: "  HTTPS://REI.com/x " }).data?.url).toBe("https://rei.com/x");
    expect(parse({ url: "rei.com/product/1" }).data?.url).toBe("https://rei.com/product/1");
    expect(parse({ url: "http://shop.example.test" }).data?.url).toBe("http://shop.example.test/");
  });

  it("rejects javascript: URL", () => {
    for (const url of [
      "javascript:alert(1)",
      "JavaScript:alert(document.cookie)",
      " javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "mailto:ann@example.test",
      "ftp://files.example.test/a",
    ]) {
      expect(errorsFor({ url }), url).toEqual({
        url: "Paste a web link that starts with https://",
      });
    }
  });

  it("rejects non-URL text", () => {
    for (const url of ["not a link", "hello", "https://", "https://user:pw@rei.com/", "http://x"]) {
      expect(errorsFor({ url }).url, url).toBe("Paste a web link that starts with https://");
    }
    expect(errorsFor({ url: `https://rei.com/${"a".repeat(2048)}` }).url).toBeDefined();
  });

  it('the link is optional: blank is no link, like "Socks" (#90); a bad link still errors', () => {
    expect(parse({ title: "Socks", url: "" }).data).toMatchObject({ title: "Socks", url: null });
    expect(parse({ url: "   " }).data?.url).toBeNull();
    expect(errorsFor({ url: "not a link" })).toEqual({
      url: "Paste a web link that starts with https://",
    });
    expect(errorsFor({ url: "javascript:alert(1)" }).url).toBe(
      "Paste a web link that starts with https://",
    );
    expect(errorsFor({ url: `https://rei.com/${"a".repeat(2048)}` }).url).toBeDefined();
  });

  it("an imported draft still needs its link (#90)", () => {
    const draft = (url: string) => draftItemInput.safeParse({ ...BASE, url });
    for (const url of ["", "   "]) {
      const result = draft(url);
      expect(result.success, JSON.stringify(url)).toBe(false);
      expect(result.success ? {} : itemFieldErrors(result.error)).toEqual({
        url: "Paste a link to the product.",
      });
    }
    expect(draft("rei.com/product/1").data?.url).toBe("https://rei.com/product/1");
  });

  it('parses "$24.99" to 2499 cents', () => {
    const cents = (price: string) => parse({ price }).data?.priceCents;
    expect(cents("$24.99")).toBe(2499);
    expect(cents("24.99")).toBe(2499);
    expect(cents(" $ 24.99 ")).toBe(2499);
    expect(cents("0.29")).toBe(29);
    expect(cents("19.9")).toBe(1990);
    expect(cents(".5")).toBe(50);
    expect(cents("24")).toBe(2400);
    expect(cents("24.")).toBe(2400);
    expect(cents("$1,299.50")).toBe(129950);
    expect(cents("0")).toBe(0);
    // Floating point would give 1004.9999 for 10.05 * 100.
    expect(cents("10.05")).toBe(1005);
    expect(Number.isInteger(cents("1.13"))).toBe(true);
    // And back into the field when editing.
    expect(priceFieldText(2499)).toBe("24.99");
    expect(priceFieldText(1990)).toBe("19.90");
    expect(priceFieldText(2400)).toBe("24");
    expect(priceFieldText(5)).toBe("0.05");
  });

  it("rejects negative price", () => {
    expect(errorsFor({ price: "-5" })).toEqual({ price: "Price can't be negative." });
    expect(errorsFor({ price: "$-24.99" })).toEqual({ price: "Price can't be negative." });
    for (const price of ["24.999", "abc", "$", ".", "1e3", "12,34", "24.99.1"]) {
      expect(errorsFor({ price }).price, price).toBe("Enter a price like 24.99.");
    }
    expect(errorsFor({ price: "1000000.01" }).price).toBe("That price is too high.");
  });

  it("price optional", () => {
    expect(parse({ price: "" }).data?.priceCents).toBeNull();
    expect(parse({ price: "   " }).data?.priceCents).toBeNull();
  });

  it("title required, note max length", () => {
    expect(errorsFor({ title: "  " })).toEqual({ title: "Say what it is." });
    expect(errorsFor({ title: "x".repeat(121) }).title).toBe("Use 120 characters or fewer.");
    expect(parse({ title: `  ${"x".repeat(120)}  ` }).data?.title).toHaveLength(120);

    expect(parse({ note: "x".repeat(NOTE_MAX) }).success).toBe(true);
    expect(errorsFor({ note: "x".repeat(NOTE_MAX + 1) })).toEqual({
      note: "Use 500 characters or fewer.",
    });
    expect(parse({ note: "  " }).data?.note).toBeNull();
    expect(parse({ note: " Agave, not black. " }).data?.note).toBe("Agave, not black.");
  });

  it("image link is optional, http(s) only, like the product link", () => {
    expect(parse({}).data?.imageUrl).toBeNull();
    expect(parse({ image: "   " }).data?.imageUrl).toBeNull();
    expect(parse({ image: "cdn.example.test/mug.jpg" }).data?.imageUrl).toBe(
      "https://cdn.example.test/mug.jpg",
    );
    for (const image of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "file:///etc/passwd",
      "https://user:pw@cdn.example.test/a.png",
      `https://cdn.example.test/${"a".repeat(2048)}`,
    ]) {
      expect(errorsFor({ image }), image).toEqual({
        image: "Paste an image link that starts with https://",
      });
    }
  });

  it("reports every bad field at once", () => {
    expect(Object.keys(errorsFor({ title: "", url: "javascript:x", price: "-1" }))).toEqual([
      "title",
      "url",
      "price",
    ]);
  });
});
