import {
  normalizeProductUrl,
  parsePriceCents,
  PRICE_MAX_CENTS,
  TITLE_MAX,
  URL_MAX,
} from "@/items/input";
import { isPublicAddress } from "./address";

// What a product page says about itself, for filling in a new wish. Each field comes from the first
// source that has it: JSON-LD Product/Offer, then OpenGraph (and Twitter cards), then <title>.
// One forward pass over the markup, no DOM: a page is untrusted input and only a few tags matter.
// Parsing runs after fetch-page's deadline, so every step here is linear in the page's size.

export type LinkPreview = { title?: string; priceCents?: number; imageUrl?: string };

type Found = { title?: string; price?: unknown; currency?: unknown; image?: unknown };

export function parseProductPage(html: string, pageUrl: string): LinkPreview {
  const { jsonLd, meta, title: titleText } = scan(html);
  const product = jsonLdProduct(jsonLd);
  const siteName = clean(meta.get("og:site_name"));

  const title =
    clean(product.title) ??
    clean(meta.get("og:title") ?? meta.get("twitter:title")) ??
    withoutSiteName(clean(titleText), siteName);

  const ldPrice = usd(product.currency) ? toCents(product.price) : undefined;
  const ogCurrency = meta.get("product:price:currency") ?? meta.get("og:price:currency");
  const ogPrice = usd(ogCurrency)
    ? toCents(meta.get("product:price:amount") ?? meta.get("og:price:amount"))
    : undefined;
  const priceCents = ldPrice ?? ogPrice;

  const imageUrl =
    imageLink(product.image, pageUrl) ??
    imageLink(
      meta.get("og:image:secure_url") ??
        meta.get("og:image") ??
        meta.get("og:image:url") ??
        meta.get("twitter:image") ??
        meta.get("twitter:image:src"),
      pageUrl,
    );

  return {
    ...(title && { title: clip(title) }),
    ...(priceCents !== undefined && { priceCents }),
    ...(imageUrl && { imageUrl }),
  };
}

// ---------- JSON-LD ----------

const PRODUCT_TYPES = new Set(["Product", "ProductGroup", "IndividualProduct", "ProductModel"]);

function jsonLdProduct(scripts: string[]): Found {
  for (const body of scripts) {
    let data: unknown;
    try {
      data = JSON.parse(body.replace(/^\s*(<!--|<!\[CDATA\[)|(-->|\]\]>)\s*$/g, ""));
    } catch {
      continue;
    }
    const product = findProduct(data, 0);
    if (product) return fromProduct(product);
  }
  return {};
}

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findProduct(value: unknown, depth: number): Node | null {
  if (depth > 6) return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findProduct(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isNode(value)) return null;
  const types = [value["@type"]].flat().filter((t): t is string => typeof t === "string");
  // "Product", "schema:Product" and "https://schema.org/Product" alike.
  if (types.some((t) => PRODUCT_TYPES.has(t.split(/[/:#]/).at(-1) ?? ""))) return value;
  return findProduct(value["@graph"], depth + 1);
}

function fromProduct(product: Node): Found {
  const variant = [product.hasVariant].flat().find(isNode);
  const offer = firstOffer(product.offers, 0) ?? (variant && firstOffer(variant.offers, 0));
  const spec = offer && [offer.priceSpecification].flat().find(isNode);
  return {
    title: typeof product.name === "string" ? product.name : undefined,
    price: offer?.price ?? offer?.lowPrice ?? spec?.price,
    currency: offer?.priceCurrency ?? spec?.priceCurrency,
    image: firstImage(product.image) ?? (variant && firstImage(variant.image)),
  };
}

function firstOffer(offers: unknown, depth: number): Node | undefined {
  const offer = [offers].flat().find(isNode);
  // An AggregateOffer may list its offers.
  const listing = offer && offer.price === undefined && offer.lowPrice === undefined;
  if (listing && offer.offers && depth < 6) return firstOffer(offer.offers, depth + 1) ?? offer;
  return offer;
}

function firstImage(image: unknown): string | undefined {
  const first = [image].flat()[0];
  if (typeof first === "string") return first;
  if (isNode(first)) {
    const url = first.url ?? first.contentUrl;
    return typeof url === "string" ? url : undefined;
  }
  return undefined;
}

// ---------- The scanner ----------

type Page = {
  /** Bodies of <script type="application/ld+json">, in page order. */
  jsonLd: string[];
  /** OpenGraph and similar meta tags by lowercased property/name; the first of each wins. */
  meta: Map<string, string>;
  /** The first <title>'s raw text. */
  title?: string;
};

/** Elements whose contents are text, not markup, so tag-like text inside them is skipped. */
const RAW_TEXT = new Set(["script", "style", "title", "textarea"]);

/**
 * A simplified HTML tokenizer: start tags with their attributes, end tags, comments and raw-text
 * bodies. Every step moves `pos` forward and every search starts at `pos`, so the whole scan is
 * linear in the page's length. Markup cut off by the end of the page (an unclosed tag, quote or
 * comment) ends the scan, as it does in a browser.
 */
function scan(html: string): Page {
  const page: Page = { jsonLd: [], meta: new Map() };
  let pos = 0;
  while (pos < html.length) {
    const lt = html.indexOf("<", pos);
    if (lt < 0) break;
    if (html.startsWith("<!--", lt)) {
      const close = html.indexOf("-->", lt + 4);
      if (close < 0) break;
      pos = close + 3;
      continue;
    }
    const next = html[lt + 1];
    if (!isLetter(next)) {
      // An end tag, doctype or processing instruction has nothing to read before its ">".
      if (next === "/" || next === "!" || next === "?") {
        const close = html.indexOf(">", lt + 2);
        if (close < 0) break;
        pos = close + 1;
      } else {
        pos = lt + 1;
      }
      continue;
    }
    const tag = startTag(html, lt + 1);
    if (!tag) break;
    pos = tag.end;
    if (tag.name === "meta") {
      const a = tag.attributes;
      const key = (a.get("property") ?? a.get("name") ?? a.get("itemprop"))?.trim().toLowerCase();
      const content = a.get("content");
      if (key && content !== undefined && !page.meta.has(key)) page.meta.set(key, content);
    } else if (RAW_TEXT.has(tag.name)) {
      const close = closingTag(html, tag.name, pos);
      const body = html.slice(pos, close?.start);
      if (tag.name === "title") page.title ??= body;
      const type = tag.attributes.get("type")?.trim().toLowerCase();
      if (tag.name === "script" && type === "application/ld+json") page.jsonLd.push(body);
      if (!close) break;
      pos = close.end;
    }
  }
  return page;
}

function isLetter(char: string | undefined): boolean {
  return char !== undefined && /^[a-z]$/i.test(char);
}

function isSpace(char: string | undefined): boolean {
  return char !== undefined && /^[\t\n\f\r ]$/.test(char);
}

/**
 * The start tag whose name begins at `pos`: its lowercased name, its attributes (raw values; the
 * first of each name wins) and where it ends, just past its ">". Null when the page ends first.
 */
function startTag(html: string, pos: number) {
  const nameStart = pos;
  while (pos < html.length && !isSpace(html[pos]) && html[pos] !== "/" && html[pos] !== ">") pos++;
  const name = html.slice(nameStart, pos).toLowerCase();
  const attributes = new Map<string, string>();
  for (;;) {
    while (isSpace(html[pos]) || html[pos] === "/") pos++;
    if (pos >= html.length) return null;
    if (html[pos] === ">") return { name, attributes, end: pos + 1 };
    // An attribute name is at least one character, even "=" or a quote.
    const keyStart = pos++;
    while (pos < html.length && !isSpace(html[pos]) && !"/>=".includes(html[pos])) pos++;
    const key = html.slice(keyStart, pos).toLowerCase();
    let value = "";
    while (isSpace(html[pos])) pos++;
    if (html[pos] === "=") {
      pos++;
      while (isSpace(html[pos])) pos++;
      const quote = html[pos];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, pos + 1);
        if (close < 0) return null;
        value = html.slice(pos + 1, close);
        pos = close + 1;
      } else {
        const valueStart = pos;
        while (pos < html.length && !isSpace(html[pos]) && html[pos] !== ">") pos++;
        value = html.slice(valueStart, pos);
      }
    }
    // Raw: clean() decodes entities exactly once, whatever the source.
    if (!attributes.has(key)) attributes.set(key, value);
  }
}

/** Where the next `</name>` (any case, optional whitespace before ">") at or after `pos` is. */
function closingTag(html: string, name: string, pos: number) {
  const pattern = new RegExp(`</${name}\\s*>`, "gi");
  pattern.lastIndex = pos;
  const match = pattern.exec(html);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
}

// ---------- Values ----------

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  trade: "™",
  reg: "®",
  copy: "©",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] !== "#") return NAMED[body.toLowerCase()] ?? entity;
    const code =
      body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

/** Entities decoded, control characters dropped, whitespace collapsed; undefined when empty. */
function clean(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = decodeEntities(value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text || undefined;
}

/** "Trail mug | Example Shop" -> "Trail mug" when the page says it is "Example Shop". */
function withoutSiteName(title: string | undefined, siteName: string | undefined) {
  if (!title || !siteName || siteName.length >= title.length) return title;
  const end = title.length - siteName.length;
  if (title.slice(end).toLowerCase() !== siteName.toLowerCase()) return title;
  // Both went through clean(), so there is at most one space either side of the separator.
  const rest = title.slice(0, end).replace(/ ?[|\-–—:·] ?$/, "");
  return rest.length < end && rest ? rest : title;
}

/** Fits the editor's title limit, cut at a word where one is near. */
function clip(title: string): string {
  if (title.length <= TITLE_MAX) return title;
  const cut = title.slice(0, TITLE_MAX);
  const space = cut.lastIndexOf(" ");
  return (space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trim();
}

/** Prices are shown in dollars: a price in another currency is left for the user to fill in. */
function usd(currency: unknown): boolean {
  return currency === undefined || (typeof currency === "string" && /^\s*usd\s*$/i.test(currency));
}

/** 24.99, "24.99", "$1,299.00" as whole cents; undefined for anything else, zero or too big. */
function toCents(price: unknown): number | undefined {
  let cents: number | undefined;
  if (
    typeof price === "number" ||
    (typeof price === "string" && /^\s*\d+(\.\d+)?\s*$/.test(price))
  ) {
    const exact = Number(price) * 100;
    const rounded = Math.round(exact);
    cents = Math.abs(exact - rounded) < 1e-6 ? rounded : undefined;
  } else if (typeof price === "string") {
    const parsed = parsePriceCents(price);
    cents = parsed.ok && parsed.cents !== null ? parsed.cents : undefined;
  }
  if (cents === undefined || !Number.isSafeInteger(cents)) return undefined;
  return cents > 0 && cents <= PRICE_MAX_CENTS ? cents : undefined;
}

/**
 * An absolute http(s) image link, resolved against the page. A link to a private or loopback IP
 * address is dropped: family members' browsers would load it from their own network.
 */
function imageLink(raw: unknown, pageUrl: string): string | undefined {
  const text = clean(raw);
  if (!text) return undefined;
  let absolute: string;
  try {
    absolute = new URL(text, pageUrl).href;
  } catch {
    return undefined;
  }
  const url = normalizeProductUrl(absolute);
  if (!url || url.length > URL_MAX) return undefined;
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (!isPublicAddress(host)) return undefined;
  }
  return url;
}
