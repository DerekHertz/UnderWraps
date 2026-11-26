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
// Plain string scanning, no DOM: a page is untrusted input and only a few tags matter.

export type LinkPreview = { title?: string; priceCents?: number; imageUrl?: string };

type Found = { title?: string; price?: unknown; currency?: unknown; image?: unknown };

export function parseProductPage(html: string, pageUrl: string): LinkPreview {
  const product = jsonLdProduct(html);
  const meta = metaTags(html);
  const siteName = clean(meta.get("og:site_name"));

  const title =
    clean(product.title) ??
    clean(meta.get("og:title") ?? meta.get("twitter:title")) ??
    withoutSiteName(clean(titleTag(html)), siteName);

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

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const PRODUCT_TYPES = new Set(["Product", "ProductGroup", "IndividualProduct", "ProductModel"]);

function jsonLdProduct(html: string): Found {
  for (const [, attrs, body] of html.matchAll(SCRIPT)) {
    if (attributes(attrs).get("type")?.trim().toLowerCase() !== "application/ld+json") continue;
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
  const offer = firstOffer(product.offers) ?? (variant && firstOffer(variant.offers));
  const spec = offer && [offer.priceSpecification].flat().find(isNode);
  return {
    title: typeof product.name === "string" ? product.name : undefined,
    price: offer?.price ?? offer?.lowPrice ?? spec?.price,
    currency: offer?.priceCurrency ?? spec?.priceCurrency,
    image: firstImage(product.image) ?? (variant && firstImage(variant.image)),
  };
}

function firstOffer(offers: unknown): Node | undefined {
  const offer = [offers].flat().find(isNode);
  // An AggregateOffer may list its offers.
  if (offer && offer.price === undefined && offer.lowPrice === undefined && offer.offers) {
    return firstOffer(offer.offers) ?? offer;
  }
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

// ---------- <meta> and <title> ----------

/** Script, style and comment bodies, which can hold tag-like text that isn't markup. */
const NOT_MARKUP = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi;
const META = /<meta\b([^>]*)>/gi;

/** OpenGraph and similar meta tags by lowercased property/name; the first of each wins. */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const [, attrs] of html.replace(NOT_MARKUP, "").matchAll(META)) {
    const a = attributes(attrs);
    const key = (a.get("property") ?? a.get("name") ?? a.get("itemprop"))?.trim().toLowerCase();
    const content = a.get("content");
    if (key && content !== undefined && !tags.has(key)) tags.set(key, content);
  }
  return tags;
}

function titleTag(html: string): string | undefined {
  return /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html.replace(NOT_MARKUP, ""))?.[1];
}

const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

function attributes(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name, double, single, bare] of text.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase();
    // Raw: clean() decodes entities exactly once, whatever the source.
    if (!found.has(key)) found.set(key, double ?? single ?? bare ?? "");
  }
  return found;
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
  if (!title || !siteName) return title;
  const suffix = new RegExp(`\\s*[|\\-–—:·]\\s*${escapeRegExp(siteName)}$`, "i");
  return title.replace(suffix, "") || title;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
