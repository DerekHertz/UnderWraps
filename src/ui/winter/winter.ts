/**
 * The winter layer (DESIGN.md "Winter layer"): slow snow on the night-sky heroes, the pine sprig
 * beside every knot, and the days-to-Christmas line in the brand bar. Every piece carries `.xmas`
 * and shows only while html[data-season="xmas"] (src/ui/season.css), so this one switch removes the
 * whole layer. Turn it off after the season.
 */
export const WINTER = true;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days from `today` (a local calendar date) to the next Christmas Day: 27 on Nov 28, 0 on the
 * day itself, and next year's count from Dec 26.
 */
export function daysToChristmas(today: { year: number; month: number; day: number }): number {
  const start = Date.UTC(today.year, today.month - 1, today.day);
  let christmas = Date.UTC(today.year, 11, 25);
  if (start > christmas) christmas = Date.UTC(today.year + 1, 11, 25);
  return Math.round((christmas - start) / DAY_MS);
}

/** "27 days to Christmas", "1 day to Christmas", "Merry Christmas". */
export function daysToChristmasLine(days: number): string {
  if (days === 0) return "Merry Christmas";
  return days === 1 ? "1 day to Christmas" : `${days} days to Christmas`;
}
