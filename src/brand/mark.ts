/**
 * The Under Wraps mark: one furoshiki bundle, the lattice cloth from #1 tied with two ears and a
 * nub. This file is its single source. `src/brand/BrandMark.tsx` draws it inline (header, sign-in), and
 * `scripts/brand-assets.ts` writes the SVG files in src/brand/ and every app icon from it.
 *
 * Geometry lives in a 64-unit box. Two levels of detail:
 * - "full": the lattice cloth with folds and shading, for 48px and up (app icons, the header).
 * - "small": the same silhouette with one ribbon cross and no lattice, for 16 to 32px (favicons),
 *   where thin stripes would only blur into the cloth.
 */

/** Brand colours, the same values as the tokens in src/ui/theme.css (src/brand/brand.test.ts checks). */
export const BRAND = {
  cobalt: "#2d4cb3",
  cobaltDeep: "#213a8c",
  butter: "#f4cb4f",
  tomato: "#e2583e",
  card: "#fffdf8",
  bg: "#f6f2ea",
  ink: "#1f2440",
  white: "#ffffff",
  shade: "#281c10",
} as const;

export type Detail = "full" | "small";

/** One drawn shape. `clip: "cloth"` keeps it inside the bundle's body. */
export type Shape = {
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  clip?: "cloth";
};

/** The bundle's body: a soft pouch, its top corners gathered up into the knot. */
export const BODY =
  "M9 40C9 31 14 28.5 21 27.5C25 27 28 24.5 32 24.5S39 27 43 27.5C50 28.5 55 31 55 40V50C55 55.5 51.5 59 46 59H18C12.5 59 9 55.5 9 50Z";

const EAR_L = "M31.5 27C23 27 13.5 21 10 8C21 8.5 29.5 14.5 34 23.5Z";
const EAR_R = "M32.5 27C41 27 50.5 21 54 8C43 8.5 34.5 14.5 30 23.5Z";
// The shaded inner half of each ear, where the cloth turns under.
const EAR_L_SHADE = "M31.5 27C23 27 13.5 21 10 8C16.5 15.5 24 21 33 24Z";
const EAR_R_SHADE = "M32.5 27C41 27 50.5 21 54 8C47.5 15.5 40 21 31 24Z";
const NUB = "M25 27.5C25 22.5 28 19.5 32 19.5S39 22.5 39 27.5C39 30.5 36 32 32 32S25 30.5 25 27.5Z";

function stripes(axis: "x" | "y", at: number[], width: number): string {
  return at
    .map((p) => (axis === "x" ? `M${p} 20V60H${p + width}V20Z` : `M4 ${p}H60V${p + width}H4Z`))
    .join("");
}

/** The shapes, back to front. */
export function markShapes(detail: Detail): Shape[] {
  const { butter, tomato, card, white, shade } = BRAND;
  const full = detail === "full";
  const cloth: Shape[] = full
    ? [
        // The lattice (#1): thin card lines, crossed by tomato bands.
        { d: stripes("x", [15, 26, 37, 48], 1.2), fill: card, opacity: 0.8, clip: "cloth" },
        { d: stripes("y", [33, 44, 54], 1.2), fill: card, opacity: 0.8, clip: "cloth" },
        { d: stripes("x", [20, 42], 2.4), fill: tomato, opacity: 0.85, clip: "cloth" },
        { d: stripes("y", [38], 2.4), fill: tomato, opacity: 0.85, clip: "cloth" },
        // Light from above, shade at the base.
        { d: "M0 20H64V35H0Z", fill: white, opacity: 0.12, clip: "cloth" },
        { d: "M0 53H64V64H0Z", fill: shade, opacity: 0.12, clip: "cloth" },
      ]
    : [
        // A ribbon cross: at 16px it reads as a wrapped present before the knot does. The band
        // sits on whole pixels of the 16px and 32px favicon (ICONS.favicon's scale and offset).
        { d: stripes("x", [29], 6), fill: tomato, clip: "cloth" },
        { d: stripes("y", [37.65], 4.45), fill: tomato, clip: "cloth" },
      ];
  return [
    { d: BODY, fill: butter },
    ...cloth,
    // The knot's shadow on the cloth.
    {
      d: "M19 27C24 32.5 40 32.5 45 27V33C40 36.5 24 36.5 19 33Z",
      fill: shade,
      opacity: 0.16,
      clip: "cloth",
    },
    { d: EAR_L, fill: butter },
    { d: EAR_R, fill: butter },
    { d: EAR_L_SHADE, fill: shade, opacity: full ? 0.2 : 0.12 },
    { d: EAR_R_SHADE, fill: shade, opacity: full ? 0.2 : 0.12 },
    ...(full
      ? [
          // The nub in the same cloth, shaded, with its two creases.
          { d: NUB, fill: butter },
          { d: NUB, fill: shade, opacity: 0.14 },
          { d: "M29.5 22.5C29 25 29 28 29.8 30.5", stroke: shade, strokeWidth: 1, opacity: 0.3 },
          { d: "M34.5 22.5C35 25 35 28 34.2 30.5", stroke: shade, strokeWidth: 1, opacity: 0.3 },
        ]
      : // Small sizes tie the knot in the ribbon's tomato.
        [{ d: NUB, fill: tomato }]),
  ];
}
