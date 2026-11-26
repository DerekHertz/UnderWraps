import { describe, expect, it } from "vitest";
import { parseProductPage } from "./parse";

// Fixture pages, modelled on what shops serve. All names and hosts are made up.
const PAGE = "https://shop.example.test/p/trail-mug?ref=1";

const JSON_LD_PRODUCT = `<!doctype html><html><head>
<title>Enamel trail mug | Example Outfitters</title>
<meta property="og:title" content="OG title loses to JSON-LD">
<meta property="og:image" content="https://cdn.example.test/og.jpg">
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
  {"@type":"BreadcrumbList","itemListElement":[]},
  {"@type":["Product"],"name":"Enamel trail mug &amp; lid, 12 oz",
   "image":[{"@type":"ImageObject","url":"/img/mug-main.jpg"},"https://cdn.example.test/mug-2.jpg"],
   "offers":{"@type":"Offer","price":"24.99","priceCurrency":"USD"}}
]}
</script>
</head><body><h1>Enamel trail mug</h1></body></html>`;

const OG_ONLY = `<html><head>
<meta charset="utf-8">
<META PROPERTY='og:title' CONTENT='Wool socks &ndash; 3 pack'>
<meta content="https://cdn.example.test/socks.png" property="og:image">
<meta property="product:price:amount" content="1,299.00">
<meta property="product:price:currency" content="USD">
<title>ignored</title>
</head></html>`;

const TITLE_ONLY = `<html><head><title>
   Cast iron skillet  -  Example Outfitters
</title><meta property="og:site_name" content="Example Outfitters"></head><body>
<script>var fake = '<meta property="og:title" content="from a script">';</script>
</body></html>`;

const GARBAGE = `<<<>>> not html at all { "@type": "Product" } <meta <title`;

describe("parseProductPage", () => {
  it("prefers JSON-LD Product and Offer", () => {
    expect(parseProductPage(JSON_LD_PRODUCT, PAGE)).toEqual({
      title: "Enamel trail mug & lid, 12 oz",
      priceCents: 2499,
      // Relative to the page.
      imageUrl: "https://shop.example.test/img/mug-main.jpg",
    });
  });

  it("falls back to OpenGraph", () => {
    expect(parseProductPage(OG_ONLY, PAGE)).toEqual({
      title: "Wool socks – 3 pack",
      priceCents: 129900,
      imageUrl: "https://cdn.example.test/socks.png",
    });
  });

  it("falls back to <title>, without the shop's name or script text", () => {
    expect(parseProductPage(TITLE_ONLY, PAGE)).toEqual({ title: "Cast iron skillet" });
  });

  it("finds nothing in garbage", () => {
    expect(parseProductPage(GARBAGE, PAGE)).toEqual({});
    expect(parseProductPage("", PAGE)).toEqual({});
    expect(parseProductPage(`<script type="application/ld+json">{not json</script>`, PAGE)).toEqual(
      {},
    );
  });

  it("takes each field from the first source that has it", () => {
    const html = `<head><title>Plain title</title>
      <meta property="og:image" content="https://cdn.example.test/og.jpg">
      <script type="application/ld+json">{"@type":"Product","name":"LD name"}</script></head>`;
    expect(parseProductPage(html, PAGE)).toEqual({
      title: "LD name",
      imageUrl: "https://cdn.example.test/og.jpg",
    });
  });

  it("reads AggregateOffer, numeric prices, and offers on a variant", () => {
    const ld = (data: object) =>
      `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    expect(
      parseProductPage(
        ld({ "@type": "Product", name: "A", offers: { "@type": "AggregateOffer", lowPrice: 19 } }),
        PAGE,
      ).priceCents,
    ).toBe(1900);
    expect(
      parseProductPage(
        ld({
          "@type": "ProductGroup",
          name: "B",
          hasVariant: [{ "@type": "Product", offers: [{ price: 5.5, priceCurrency: "usd" }] }],
        }),
        PAGE,
      ).priceCents,
    ).toBe(550);
  });

  it("leaves out prices it can't show as dollars", () => {
    const ld = (offers: object) =>
      `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "A", offers })}</script>`;
    for (const offers of [
      { price: "24.99", priceCurrency: "EUR" },
      { price: "free" },
      { price: 0 },
      { price: -5 },
      { price: 24.999 },
      { price: 1e12 },
    ]) {
      expect(parseProductPage(ld(offers), PAGE), JSON.stringify(offers)).toEqual({ title: "A" });
    }
  });

  it("keeps only http(s) image links, and none on a private address", () => {
    const og = (image: string) => `<meta property="og:image" content="${image}">`;
    for (const image of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "http://192.168.1.1/router.png",
      "http://127.0.0.1/x.png",
      "http://[::1]/x.png",
      "https://user:pw@cdn.example.test/x.png",
    ]) {
      expect(parseProductPage(og(image), PAGE), image).toEqual({});
    }
    expect(parseProductPage(og("//cdn.example.test/x.png"), PAGE).imageUrl).toBe(
      "https://cdn.example.test/x.png",
    );
  });

  it("fits a long title to the editor's limit at a word", () => {
    const words = "Deluxe ".repeat(40).trim();
    const { title } = parseProductPage(`<title>${words}</title>`, PAGE);
    expect(title!.length).toBeLessThanOrEqual(120);
    expect(title!.endsWith("Deluxe")).toBe(true);
  });

  it("reads markup the way a browser does: quoted '>', comments, and raw text", () => {
    const html = `<head><!-- <meta property="og:title" content="commented out"> -->
      <style>a::after { content: '<meta property="og:image" content="https://x.test/a.png">' }</style>
      <meta property="og:title" content="Mug > Cup" /><meta name=twitter:image content=https://cdn.example.test/m.jpg>
      <title>Ignored <b>title</title></head>`;
    expect(parseProductPage(html, PAGE)).toEqual({
      title: "Mug > Cup",
      imageUrl: "https://cdn.example.test/m.jpg",
    });
    expect(parseProductPage("<title>Unclosed <meta", PAGE)).toEqual({ title: "Unclosed <meta" });
  });

  it("parses a hostile 1 MiB page in linear time", () => {
    const MiB = 1024 * 1024;
    const fill = (unit: string) => unit.repeat(Math.ceil(MiB / unit.length)).slice(0, MiB);
    const siteName = fill("| ").slice(0, MiB / 2);
    const pages = {
      "<script": fill("<script"),
      "<script>": fill("<script>"),
      '<script type="application/ld+json">': fill('<script type="application/ld+json">'),
      "<meta": fill("<meta"),
      "<meta a=": fill("<meta a="),
      "<style>": fill("<style>"),
      "<title>": fill("<title>"),
      "<!--": fill("<!--"),
      "</": fill("</"),
      "<a	": fill("<a	"),
      "&#": fill("&#"),
      "site name": `<title>${siteName}x</title><meta property="og:site_name" content="${siteName}">`,
      "nested offers": `<script type="application/ld+json">{"@type":"Product","offers":${'{"offers":'.repeat(MiB / 12)}1${"}".repeat(MiB / 12)}}</script>`,
    };
    for (const [name, html] of Object.entries(pages)) {
      const started = performance.now();
      try {
        parseProductPage(html, PAGE);
      } catch {
        // Only the time matters here; previewUrl turns a throw into an empty preview.
      }
      expect(performance.now() - started, name).toBeLessThan(500);
    }
  });
});
