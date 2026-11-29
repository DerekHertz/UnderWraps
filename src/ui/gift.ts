/**
 * Display rules shared by gifts and cards: the older CSS cloths (src/ui/cloths.css), how a price
 * reads, and the name a chip uses. Pure functions so components and tests share one definition.
 */

export const CLOTHS = ["wave", "shibori", "lattice", "cloud", "kasuri", "rings"] as const;
export type Cloth = (typeof CLOTHS)[number];

export function clothClass(cloth: Cloth): `cloth-${Cloth}` {
  return `cloth-${cloth}`;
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
