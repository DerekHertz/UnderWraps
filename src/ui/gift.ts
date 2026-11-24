/**
 * Display rules for a gift on the pile: which cloth, what footprint, how the price reads.
 * Pure functions so the tile and the tests share one definition.
 */

export const CLOTHS = ["wave", "shibori", "lattice", "cloud", "kasuri", "rings"] as const;
export type Cloth = (typeof CLOTHS)[number];

/** The cloth for an item, stable for its id so a gift keeps its wrapping across visits. */
export function clothFor(itemId: string): Cloth {
  let h = 0;
  for (const ch of itemId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLOTHS[h % CLOTHS.length];
}

export function clothClass(cloth: Cloth): `cloth-${Cloth}` {
  return `cloth-${cloth}`;
}

/** s: under $30 · m: $30–99.99 · l: $100 and up. An item without a price is small. */
export type TileSize = "s" | "m" | "l";

export function sizeForPrice(priceCents: number | null): TileSize {
  if (priceCents === null || priceCents < 30_00) return "s";
  if (priceCents < 100_00) return "m";
  return "l";
}

const wholeDollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const withCents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** "$210", "$39.95": cents only when there are any. */
export function formatPrice(priceCents: number): string {
  return priceCents % 100 === 0
    ? wholeDollars.format(priceCents / 100)
    : withCents.format(priceCents / 100);
}

const FAMILY_TITLE = /^(Grandma|Grandpa|Aunt|Auntie|Uncle)\s+/;

/** "Grandma Ruth" -> "Ruth", for chips and asides where the title is noise. */
export function shortName(name: string): string {
  return name.replace(FAMILY_TITLE, "");
}

/** The first letter of the short name, for stickers and avatars. */
export function initialOf(name: string): string {
  return shortName(name).slice(0, 1).toUpperCase();
}
