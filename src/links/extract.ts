import { normalizeProductUrl, URL_MAX } from "@/items/input";

// Pulling product links out of whatever people paste or share: a list kept in a doc, a chat
// message, "Look at this! https://...". Pure, so the import screen counts links as you type and
// the server reaches the same answer.

/** Links one import takes. More are left out, and the screen says how many. */
export const IMPORT_MAX = 25;

/** Pasted text the import reads. A doc-length list of links fits many times over. */
export const PASTE_MAX = 100_000;

// "http://" or "https://" and everything up to whitespace or a character that can't be in a link
// as written in text. One forward scan: no nested quantifiers, so it is linear in the text.
const CANDIDATE = /https?:\/\/[^\s<>"'`{}|\\^]+/gi;

/** Punctuation (and closing quotes) that end a sentence rather than a link: "see https://a.example/x." */
const TRAILING = /[.,;:!?*_~’”»]+$/;
const CLOSERS: Record<string, string> = { ")": "(", "]": "[" };

/** `raw` without the sentence punctuation and unmatched closing brackets after it. */
function trimEnd(raw: string): string {
  let url = raw;
  for (;;) {
    const before = url;
    url = url.replace(TRAILING, "");
    const last = url.at(-1);
    if (last && last in CLOSERS) {
      const open = CLOSERS[last];
      const opens = url.split(open).length - 1;
      const closes = url.split(last).length - 1;
      // "(https://a.example/x)" or "[link](https://a.example/x)": the bracket belongs to the text.
      // "https://en.wikipedia.org/wiki/Kite_(toy)": it belongs to the link.
      if (closes > opens) url = url.slice(0, -1);
    }
    if (url === before) return url;
  }
}

export type ExtractedLinks = {
  /** The first IMPORT_MAX different links, normalized, in the order they appear. */
  links: string[];
  /** Links that appeared again (after normalizing: "HTTPS://Shop.example/x" is "https://shop.example/x"). */
  repeats: number;
  /** Different links past the first IMPORT_MAX. */
  overLimit: number;
  /** Things that started like a link but aren't one the editor would save (no dot in the host, too long, a password in it). */
  unusable: number;
};

/** Every http(s) link in `text`, deduplicated and capped at `max`, with counts of what was left out. */
export function extractLinks(text: string, max = IMPORT_MAX): ExtractedLinks {
  const seen = new Set<string>();
  const links: string[] = [];
  let repeats = 0;
  let overLimit = 0;
  let unusable = 0;
  for (const [match] of text.slice(0, PASTE_MAX).matchAll(CANDIDATE)) {
    // Anything this long is no saveable link whatever its ending, and trimEnd stays cheap.
    const url = match.length <= URL_MAX + 64 ? normalizeProductUrl(trimEnd(match)) : null;
    if (!url || url.length > URL_MAX) {
      unusable++;
    } else if (seen.has(url)) {
      repeats++;
    } else {
      seen.add(url);
      if (links.length < max) links.push(url);
      else overLimit++;
    }
  }
  return { links, repeats, overLimit, unusable };
}

/** The link a share sheet sent to `/add`: what the app or Shortcut passed, as `url` and `text`. */
export type SharedLink = { kind: "link"; url: string } | { kind: "invalid" } | { kind: "none" };

/**
 * The link in `url`, when one was sent: if that isn't a link the editor would save, the share is
 * "invalid". With no `url` (many Android apps share "Look at this! https://..." as text alone),
 * the first link in `text`, and "invalid" if there's none. Nothing shared: "none".
 */
export function sharedLink(params: { url?: unknown; text?: unknown }): SharedLink {
  const url = typeof params.url === "string" ? params.url.trim() : "";
  const text = typeof params.text === "string" ? params.text : "";
  if (url) {
    const direct = url.length <= URL_MAX ? normalizeProductUrl(url) : null;
    return direct && direct.length <= URL_MAX ? { kind: "link", url: direct } : { kind: "invalid" };
  }
  const [first] = extractLinks(text, 1).links;
  if (first) return { kind: "link", url: first };
  return text.trim() ? { kind: "invalid" } : { kind: "none" };
}
