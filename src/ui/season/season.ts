/**
 * The winter layer is one attribute on <html>: data-season="xmas" shows every .xmas element,
 * anything else hides them (src/ui/season.css). The root layout sets it from WINTER
 * (src/ui/winter/winter.ts); the /dev pages can override it.
 */
export const SEASONS = ["xmas", "off"] as const;
export type Season = (typeof SEASONS)[number];

/**
 * An inline script for the top of <body>: it sets the season before first paint, so the winter
 * layer never flashes in or out. `?season=off` or `?season=xmas` in the URL overrides the default.
 */
export function seasonBootScript(fallback: Season): string {
  return `(function(){var q=new URLSearchParams(location.search).get("season");document.documentElement.dataset.season=q==="off"||q==="xmas"?q:${JSON.stringify(fallback)};})();`;
}
