import { contrastRatio } from "../contrast";

/**
 * The cloth system (DESIGN.md "Their Cloth"): nine traditional dyes, seven tonal patterns, and the one
 * cloth each person owns. Ported from mockups/under-wraps-r2/_tools/cloth.mjs; keep the two in step.
 *
 * Pure strings and numbers, so server components, client components and tests share one definition.
 */

/** Each dye with the lighter tint of its own hue that draws its pattern (the Tonal Cloth Rule). */
export const DYES = {
  ai: { bg: "#22305f", fg: "#a9b6de" }, // indigo
  beni: { bg: "#a3262d", fg: "#e7a19d" }, // berry red
  kaki: { bg: "#b9482a", fg: "#efbfa5" }, // persimmon
  matsu: { bg: "#2c5a49", fg: "#a6c9b6" }, // pine
  azuki: { bg: "#6d3044", fg: "#d8a8b5" }, // red bean
  karashi: { bg: "#8c6a1c", fg: "#e2c675" }, // mustard
  sumi: { bg: "#2d2d34", fg: "#a3a2a2" }, // charcoal
  fuji: { bg: "#6c5f9c", fg: "#c6bde4" }, // wisteria
  nando: { bg: "#2a5460", fg: "#9fc3cc" }, // storeroom teal
} as const;

export type Dye = keyof typeof DYES;
export const DYE_NAMES = Object.keys(DYES) as Dye[];

type Tile = { w: number; h: number; body: string };

const ring = (cx: number, cy: number, bg: string, fg: string) =>
  `<circle cx="${cx}" cy="${cy}" r="11.4" fill="${bg}" stroke="${fg}" stroke-width="1"/>` +
  `<circle cx="${cx}" cy="${cy}" r="7.6" fill="none" stroke="${fg}" stroke-width="1"/>` +
  `<circle cx="${cx}" cy="${cy}" r="3.8" fill="none" stroke="${fg}" stroke-width="1"/>`;

/** One repeat of each pattern, as SVG markup, drawn in `fg` on `bg`. */
export const PATTERNS = {
  // overlapping waves
  seigaiha: (bg: string, fg: string): Tile => ({
    w: 24,
    h: 12,
    body:
      `<rect width="24" height="12" fill="${bg}"/>` +
      (
        [
          [12, 0],
          [0, 6],
          [24, 6],
          [12, 12],
          [0, 18],
          [24, 18],
        ] as const
      )
        .map(([x, y]) => ring(x, y, bg, fg))
        .join(""),
  }),
  // interlocked circles
  shippo: (bg: string, fg: string): Tile => ({
    w: 16,
    h: 16,
    body:
      `<rect width="16" height="16" fill="${bg}"/>` +
      (
        [
          [0, 0],
          [16, 0],
          [0, 16],
          [16, 16],
        ] as const
      )
        .map(
          ([x, y]) =>
            `<circle cx="${x}" cy="${y}" r="11.31" fill="none" stroke="${fg}" stroke-width="1"/>`,
        )
        .join("") +
      `<circle cx="8" cy="8" r="1.1" fill="${fg}"/><circle cx="0" cy="0" r="1.1" fill="${fg}"/><circle cx="16" cy="0" r="1.1" fill="${fg}"/><circle cx="0" cy="16" r="1.1" fill="${fg}"/><circle cx="16" cy="16" r="1.1" fill="${fg}"/>`,
  }),
  // scales
  uroko: (bg: string, fg: string): Tile => ({
    w: 14,
    h: 12,
    body: `<rect width="14" height="12" fill="${bg}"/><path d="M0 12 7 0l7 12Z" fill="${fg}" opacity=".82"/>`,
  }),
  // check
  ichimatsu: (bg: string, fg: string): Tile => ({
    w: 14,
    h: 14,
    body: `<rect width="14" height="14" fill="${bg}"/><rect width="7" height="7" fill="${fg}" opacity=".8"/><rect x="7" y="7" width="7" height="7" fill="${fg}" opacity=".8"/>`,
  }),
  // fawn dots
  kanoko: (bg: string, fg: string): Tile => ({
    w: 10,
    h: 10,
    body: `<rect width="10" height="10" fill="${bg}"/><circle cx="2.5" cy="2.5" r="1.25" fill="${fg}"/><circle cx="7.5" cy="7.5" r="1.25" fill="${fg}"/>`,
  }),
  // stripes
  shima: (bg: string, fg: string): Tile => ({
    w: 9,
    h: 9,
    body: `<rect width="9" height="9" fill="${bg}"/><rect width="1.8" height="9" fill="${fg}" opacity=".9"/><rect x="4.6" width=".7" height="9" fill="${fg}" opacity=".7"/>`,
  }),
  // rising steam
  tatewaku: (bg: string, fg: string): Tile => ({
    w: 16,
    h: 24,
    body:
      `<rect width="16" height="24" fill="${bg}"/>` +
      `<path d="M4 0C0 6 0 6 4 12s4 6 0 12M12 0c4 6 4 6 0 12s-4 6 0 12" fill="none" stroke="${fg}" stroke-width="1.1"/>`,
  }),
} as const;

export type Pattern = keyof typeof PATTERNS;
export const PATTERN_NAMES = Object.keys(PATTERNS) as Pattern[];

/** A person's furoshiki: one pattern in one dye. */
export type Cloth = { pattern: Pattern; dye: Dye };

/**
 * The cloth a member owns, derived from their id alone (no stored choice, no DB column), so it is
 * the same on every page, for every viewer, on every visit. FNV-1a over the id's lowercase form (the
 * spelling the database returns), then the dye from the low part and the pattern from the rest, so
 * two people with the same dye usually still differ in pattern.
 */
export function clothFor(memberId: string): Cloth {
  let h = 0x811c9dc5;
  for (const ch of memberId.toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const dye = DYE_NAMES[h % DYE_NAMES.length];
  const pattern = PATTERN_NAMES[Math.floor(h / DYE_NAMES.length) % PATTERN_NAMES.length];
  return { pattern, dye };
}

/** One repeat of a cloth as SVG markup, with its size in px. */
export function clothTile({ pattern, dye }: Cloth): Tile {
  const { bg, fg } = DYES[dye];
  return PATTERNS[pattern](bg, fg);
}

/**
 * A CSS `background` that paints any box in the cloth, its repeat scaled by `scale` (the cloth
 * header uses 3). A data URI, so it needs no defs in the page.
 */
export function clothBackground(cloth: Cloth, scale = 1): string {
  const t = clothTile(cloth);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${t.w}" height="${t.h}" viewBox="0 0 ${t.w} ${t.h}">${t.body}</svg>`;
  return `${DYES[cloth.dye].bg} url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0/${t.w * scale}px ${t.h * scale}px`;
}

/** The silhouette shared by the bundle, the mark and the app icon (src/brand/icon.svg). */
export const BUNDLE_BODY = "M23 47c0-7 9-10 37-10s37 3 37 10l5 48c1 11-8 15-42 15s-43-4-42-15Z";
export const EAR_L = "M35 31C24 29 10 20 4 4c15 2 28 9 37 21Z";
export const EAR_R = "M45 31c11-2 25-11 31-27-15 2-28 9-37 21Z";

/** The pine sprig tucked beside a knot (the winter layer): its needles, computed once. */
export const SPRIG_NEEDLES = (() => {
  let d = "";
  for (let i = 0; i < 9; i++) {
    const t = 0.16 + i * 0.095;
    const x = (4 + t * 36).toFixed(1);
    const y = (21 - t * 17 - Math.sin(t * 3) * 1.5).toFixed(1);
    const l = 7.5 - i * 0.45;
    d += `M${x} ${y}l${(l * 0.25).toFixed(1)} ${(-l).toFixed(1)}M${x} ${y}l${(l * 0.95).toFixed(1)} ${(l * 0.42).toFixed(1)}`;
  }
  return d;
})();

/** `a` (0–1) of colour `top` laid over `under`, as an opaque #rrggbb. */
export function overlay(top: string, under: string, a: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(a * ch(top, i) + (1 - a) * ch(under, i))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * The cloth header's wash (DESIGN.md "Cloth header"): the dye laid over the 3x pattern, opaque and
 * darkened at the top (93% dye, 7% black) and bottom (86%, 14% black), most see-through in the
 * middle so the cloth shows tone on tone. DESIGN.md's middle is 80%, but over a pattern line that
 * leaves white text under 4.5:1 on the three lightest dyes (kaki, karashi, fuji), so each dye's
 * middle is the least opacity from 80% up at which white text over its lightest pixel, the pattern's
 * own tint, still reaches 4.5:1. tokens.test.ts holds every dye to it.
 */
export function headerWash(dye: Dye): { top: number; mid: number; bottom: number } {
  const { bg, fg } = DYES[dye];
  let mid = 80;
  while (mid < 100 && contrastRatio("#ffffff", overlay(bg, fg, mid / 100)) < 4.5) mid++;
  return { top: 93, mid, bottom: 86 };
}
