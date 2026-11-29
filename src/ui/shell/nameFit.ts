import type { CSSProperties } from "react";

// A person's name as a page title sits in a box with a minimum height (#75), so the page below it
// starts in the same place for every typical name and its loading skeleton can hold that place: two
// lines of display type on a phone, one on a desktop. A name that would wrap past them is set
// smaller, just small enough to fit, so it is read whole and never cut off. The size has a floor
// (`--name-floor` in shell.css: 24px on a phone, 36px on a desktop), so it stays readable: a name
// that would need less wraps onto more lines, and the box grows to hold them.

/**
 * Kaisei Opti 700's advance widths in thousandths of an em, U+0020 to U+007E then U+00A0 to U+00FF
 * (Google Fonts v12; the font has no kerning). Any other character counts as a full em.
 */
const ADVANCES = new Map<number, number>(
  [
    [
      0x20,
      "250,400,390,780,700,886,758,280,450,450,450,750,350,400,350,500,590,590,590,590,590,590,590,590,590,590,390,390,780,750,780,560,900,774,694,725,821,674,610,781,837,413,456,722,670,947,780,820,624,820,707,594,690,756,754,1000,765,693,645,450,500,450,560,500,390,544,610,540,606,545,390,552,636,344,380,592,346,920,632,620,608,608,444,446,372,628,574,852,572,594,480,450,250,450,700",
    ] as const,
    [
      0xa0,
      "250,400,700,700,550,700,400,650,500,740,390,500,580,750,740,500,350,750,390,390,500,600,800,300,500,390,390,500,1000,1000,1000,560,774,774,774,774,774,774,930,725,674,674,674,674,413,413,413,413,821,780,820,820,820,820,820,750,820,756,756,756,756,693,742,615,544,544,544,544,544,544,869,540,545,545,545,545,344,344,344,344,620,632,620,620,620,620,620,750,620,628,628,628,628,594,608,594",
    ] as const,
  ].flatMap(([start, widths]) =>
    widths.split(",").map((width, i) => [start + i, Number(width) / 1000] as const),
  ),
);

/** Room for the browser's rounding, so a name sized to fit a line does. */
const SLACK = 1.02;
/**
 * The widest word, in ems, kept whole: about 30 letters, a phone's line at 20px. A longer one breaks
 * where it must (the title's overflow-wrap) rather than shrink the whole name to fit it.
 */
const WHOLE_WORD = 17;

function ems(text: string) {
  let width = 0;
  for (const char of text) width += ADVANCES.get(char.codePointAt(0)!) ?? 1;
  return width;
}

/**
 * The pieces a line can break between, as the browser wraps a name: after a space or a hyphen.
 * `ink` leaves out trailing spaces, which hang past the end of a line.
 */
function pieces(name: string) {
  return (name.match(/[^\s-]*(?:-+|\s+|$)/g) ?? [])
    .filter(Boolean)
    .map((piece) => ({ ink: ems(piece.trimEnd()), full: ems(piece), chars: [...piece] }));
}

/** How many lines `name` takes in a line `width` ems wide, wrapping anywhere a piece is too wide. */
function linesAt(parts: ReturnType<typeof pieces>, width: number) {
  let lines = 1;
  let used = 0;
  for (const part of parts) {
    if (used > 0 && used + part.ink > width) {
      lines += 1;
      used = 0;
    }
    if (part.ink <= width) {
      used += part.full;
      continue;
    }
    for (const char of part.chars) {
      const w = ems(char);
      if (used > 0 && used + w > width) {
        lines += 1;
        used = 0;
      }
      used += w;
    }
  }
  return lines;
}

/**
 * The narrowest line, in ems of the display face, that sets `name` in at most `lines` lines with
 * its words whole (up to WHOLE_WORD).
 */
export function nameWidth(name: string, lines: number) {
  const parts = pieces(name.trim());
  const widest = Math.min(WHOLE_WORD, Math.max(0, ...parts.map((part) => part.ink)));
  let fits = ems(name.trim());
  if (linesAt(parts, widest) <= lines) return Math.max(widest, 0.001) * SLACK;
  let tooNarrow = widest;
  while (fits - tooNarrow > 0.001) {
    const mid = (fits + tooNarrow) / 2;
    if (linesAt(parts, mid) <= lines) fits = mid;
    else tooNarrow = mid;
  }
  return Math.max(fits, 0.001) * SLACK;
}

/** The style that sizes `name` to its title box (`.band-name`, shell.css). */
export function nameFit(name: string): CSSProperties {
  const round = (n: number) => Math.ceil(n * 1000) / 1000;
  return {
    "--name-em-2": round(nameWidth(name, 2)),
    "--name-em-1": round(nameWidth(name, 1)),
  } as CSSProperties;
}
