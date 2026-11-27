import { describe, expect, it } from "vitest";
import { extractLinks, IMPORT_MAX, PASTE_MAX, sharedLink } from "./extract";

describe("extractLinks", () => {
  it("finds every http(s) link in mixed text, in order, normalized", () => {
    const text = `Christmas ideas 2026
- Kite: https://toys.example/kite (the red one)
- Mug —HTTPS://Shop.Example/mug?color=blue#reviews
* puzzles.example/songbirds (no scheme, not a link here)
mailto:me@example.com, ftp://files.example/x and javascript:alert(1)
<https://books.example/atlas>`;
    expect(extractLinks(text)).toEqual({
      links: [
        "https://toys.example/kite",
        "https://shop.example/mug?color=blue#reviews",
        "https://books.example/atlas",
      ],
      repeats: 0,
      overLimit: 0,
      unusable: 0,
    });
  });

  it("drops duplicates, counting them, including ones that differ only in how they're written", () => {
    const text = [
      "https://shop.example/mug",
      "https://SHOP.example/mug",
      "see https://shop.example/mug.",
      "https://shop.example/kite",
      "https://shop.example/mug",
    ].join("\n");
    expect(extractLinks(text)).toMatchObject({
      links: ["https://shop.example/mug", "https://shop.example/kite"],
      repeats: 3,
    });
  });

  it("leaves sentence punctuation and the text's own brackets out of the link", () => {
    const cases: [string, string][] = [
      ["Get this: https://shop.example/mug.", "https://shop.example/mug"],
      ["https://shop.example/mug, https://x.example/y", "https://shop.example/mug"],
      ["Really?! https://shop.example/mug?!", "https://shop.example/mug"],
      ["(https://shop.example/mug)", "https://shop.example/mug"],
      ["(see https://shop.example/mug).", "https://shop.example/mug"],
      ["[the mug](https://shop.example/mug)", "https://shop.example/mug"],
      ['"https://shop.example/mug"', "https://shop.example/mug"],
      ["“https://shop.example/mug”", "https://shop.example/mug"],
      // Brackets that belong to the link stay.
      ["https://en.wikipedia.org/wiki/Kite_(toy)", "https://en.wikipedia.org/wiki/Kite_(toy)"],
      ["(https://en.wikipedia.org/wiki/Kite_(toy))", "https://en.wikipedia.org/wiki/Kite_(toy)"],
      ["https://shop.example/search?q=mug&page=2;", "https://shop.example/search?q=mug&page=2"],
    ];
    for (const [text, link] of cases) {
      expect(extractLinks(text).links[0], text).toBe(link);
    }
  });

  it(`keeps the first ${IMPORT_MAX} different links and counts the rest`, () => {
    const links = Array.from({ length: 30 }, (_, i) => `https://shop.example/item/${i}`);
    const text = [...links, links[0], links[29]].join(" ");
    const found = extractLinks(text);
    expect(found.links).toEqual(links.slice(0, IMPORT_MAX));
    expect(found.overLimit).toBe(5);
    // A repeat of a link past the cap is still a repeat, not another one over it.
    expect(found.repeats).toBe(2);
  });

  it("counts link-like text the editor wouldn't save as unusable", () => {
    const text = [
      "http://localhost:3000/x",
      "https://user:pass@shop.example/mug",
      `https://shop.example/${"x".repeat(2100)}`,
      "https://",
    ].join(" ");
    expect(extractLinks(text)).toEqual({ links: [], repeats: 0, overLimit: 0, unusable: 3 });
  });

  it("keeps a private-address link: refusing it is the fetcher's job, and it stays a draft", () => {
    expect(extractLinks("http://127.0.0.1:8080/admin http://10.0.0.1/").links).toEqual([
      "http://127.0.0.1:8080/admin",
      "http://10.0.0.1/",
    ]);
  });

  it("is empty for text without links", () => {
    expect(extractLinks("")).toEqual({ links: [], repeats: 0, overLimit: 0, unusable: 0 });
    expect(extractLinks("a list of nice things").links).toEqual([]);
  });

  it("reads at most PASTE_MAX characters, and quickly, whatever is pasted", () => {
    const hostile = [
      `https://a.example/${")".repeat(PASTE_MAX)}`,
      `https://a.example/${".".repeat(PASTE_MAX)}`,
      "https://".repeat(PASTE_MAX / 8),
      `${"http".repeat(PASTE_MAX / 4)}`,
      `https://a.example/${"(".repeat(2000)}${")".repeat(2000)}`,
    ];
    for (const text of hostile) {
      const started = performance.now();
      extractLinks(text);
      expect(performance.now() - started).toBeLessThan(500);
    }
    const past = `${" ".repeat(PASTE_MAX)}https://shop.example/late`;
    expect(extractLinks(past).links).toEqual([]);
  });
});

describe("sharedLink", () => {
  it("takes the url a share sent", () => {
    expect(sharedLink({ url: "https://Shop.example/mug", text: "" })).toEqual({
      kind: "link",
      url: "https://shop.example/mug",
    });
    // The url wins over a link in the text.
    expect(sharedLink({ url: "https://a.example/1", text: "https://b.example/2" })).toEqual({
      kind: "link",
      url: "https://a.example/1",
    });
  });

  it("takes the first link in the text when the share has no url (many Android apps)", () => {
    expect(
      sharedLink({ text: "Look at this! https://shop.example/mug. And https://x.example/2" }),
    ).toEqual({ kind: "link", url: "https://shop.example/mug" });
    expect(sharedLink({ url: "", text: "https://shop.example/kite" })).toEqual({
      kind: "link",
      url: "https://shop.example/kite",
    });
  });

  it("is invalid for a share with no usable link, never passing the junk on", () => {
    for (const params of [
      { url: "javascript:alert(1)" },
      { url: "data:text/html,<script>alert(1)</script>" },
      { url: "ftp://files.example/x" },
      { text: "Check this out" },
      { url: "not a link", text: "nor this" },
      { url: `https://a.example/${"x".repeat(3000)}` },
      // A url that was sent but isn't usable is the share's link: never swapped for one in text.
      { url: "ftp://files.example/x", text: "https://shop.example/mug" },
      { url: "not a link", text: "see https://shop.example/mug" },
    ]) {
      expect(sharedLink(params), JSON.stringify(params).slice(0, 80)).toEqual({ kind: "invalid" });
    }
  });

  it("is none when nothing was shared", () => {
    expect(sharedLink({})).toEqual({ kind: "none" });
    expect(sharedLink({ url: "  ", text: "" })).toEqual({ kind: "none" });
    expect(sharedLink({ url: ["https://a.example/"] as unknown, text: 3 as unknown })).toEqual({
      kind: "none",
    });
  });
});
