import "server-only";
import { normalizeProductUrl } from "@/items/input";
import { fetchPage, type FetchPageOptions } from "./fetch-page";
import { parseProductPage, type LinkPreview } from "./parse";

export type { LinkPreview };

/**
 * What the page at a pasted link says about the product: `{}` when the link isn't one the editor
 * would save, the fetch is refused or fails, or the page says nothing useful. Never throws.
 */
export async function previewUrl(
  raw: string,
  options: FetchPageOptions = {},
): Promise<LinkPreview> {
  try {
    const url = normalizeProductUrl(raw);
    if (!url) return {};
    const page = await fetchPage(url, options);
    return page ? parseProductPage(page.html, page.url) : {};
  } catch {
    return {};
  }
}
