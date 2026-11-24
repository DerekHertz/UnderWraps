/**
 * The seasonal accent layer is one attribute on <html>: data-season="xmas" shows every .xmas element,
 * anything else hides them (src/ui/season.css).
 */
export const SEASONS = ["xmas", "off"] as const;
export type Season = (typeof SEASONS)[number];

/** What the event banner announces: "Christmas 2026", "Friday, Dec 25 · 31 days". */
export type Occasion = { name: string; when: string };

/**
 * The occasion each season announces. Festive touches on is Christmas; off is the plain, year-round
 * base, which announces the next occasion that isn't Christmas (a birthday). The banner shows the
 * current season's, so it always agrees with the festive switch.
 */
export type SeasonalOccasions = Record<Season, Occasion>;

export function isSeason(value: unknown): value is Season {
  return SEASONS.some((s) => s === value);
}

export function readSeason(root: HTMLElement = document.documentElement): Season {
  return root.dataset.season === "xmas" ? "xmas" : "off";
}

export function writeSeason(season: Season, root: HTMLElement = document.documentElement): void {
  root.dataset.season = season;
}

/**
 * An inline script for the top of <body>: it sets the season before first paint, so festive touches
 * never flash in or out. `?season=off` or `?season=xmas` in the URL overrides the default.
 */
export function seasonBootScript(fallback: Season): string {
  return `(function(){var q=new URLSearchParams(location.search).get("season");document.documentElement.dataset.season=q==="off"||q==="xmas"?q:${JSON.stringify(fallback)};})();`;
}
