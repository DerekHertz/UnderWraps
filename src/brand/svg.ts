import { BRAND, BODY, markShapes, type Detail, type Shape } from "./mark";
import { WORDMARK } from "./wordmark";

/** How the mark sits in an icon: bare, on a rounded cobalt tile, or on a full-bleed cobalt square. */
export type IconBackground = "none" | "tile" | "bleed";

export type IconSpec = {
  detail: Detail;
  background: IconBackground;
  /** The bundle's size as a share of the box (1 = the mark's own 64-unit drawing). */
  scale: number;
};

/** Every icon the app ships, from the mark. `scripts/brand-assets.ts` rasterizes the PNG ones. */
export const ICONS = {
  /** Browser tabs: the small mark on a rounded tile, so it holds on light and dark tab bars. */
  favicon: { detail: "small", background: "tile", scale: 0.9 },
  /** iOS home screen. iOS rounds the corners itself, so the square is full-bleed. */
  apple: { detail: "full", background: "bleed", scale: 0.8 },
  /** Install prompts and launchers that show the icon as is. */
  any: { detail: "full", background: "tile", scale: 0.82 },
  /** Android adaptive icons: everything inside the 80% safe circle, whatever mask the launcher uses. */
  maskable: { detail: "full", background: "bleed", scale: 0.66 },
} as const satisfies Record<string, IconSpec>;

const r = (n: number) => Math.round(n * 1000) / 1000;

function shapeSvg(s: Shape): string {
  const attrs = [`d="${s.d}"`];
  if (s.stroke) {
    attrs.push(
      `fill="none" stroke="${s.stroke}" stroke-width="${s.strokeWidth ?? 1}" stroke-linecap="round"`,
    );
  } else {
    attrs.push(`fill="${s.fill}"`);
  }
  if (s.opacity !== undefined && s.opacity !== 1) attrs.push(`opacity="${s.opacity}"`);
  if (s.clip) attrs.push(`clip-path="url(#uw-cloth)"`);
  return `<path ${attrs.join(" ")}/>`;
}

/** The mark's shapes as SVG markup in its 64-unit box, with the clip path they use. */
export function markBody(detail: Detail): string {
  const shapes = markShapes(detail);
  return (
    `<defs><clipPath id="uw-cloth"><path d="${BODY}"/></clipPath></defs>` +
    shapes.map(shapeSvg).join("")
  );
}

/** A square icon, 64 units, as a standalone SVG document. */
export function iconSvg(spec: IconSpec, title = "Under Wraps"): string {
  const { detail, background, scale } = spec;
  // The bundle spans y 8.5 to 58; centre it optically (a touch low, the knot is light).
  const offset = (64 - 64 * scale) / 2;
  const back =
    background === "tile"
      ? `<rect width="64" height="64" rx="14" fill="${BRAND.cobalt}"/>`
      : background === "bleed"
        ? `<rect width="64" height="64" fill="${BRAND.cobalt}"/>`
        : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${title}">` +
    back +
    `<g transform="translate(${r(offset)} ${r(offset - 1.2 * scale)}) scale(${r(scale)})">` +
    markBody(detail) +
    `</g></svg>`
  );
}

/** The wordmark alone: "Under Wraps" in Young Serif, outlined, in cobalt. */
export function wordmarkSvg(color: string = BRAND.cobalt): string {
  const { width, height, d } = WORDMARK;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Under Wraps">` +
    `<path d="${d}" fill="${color}"/></svg>`
  );
}

/** The lockup: the mark, then the wordmark, sharing a baseline-centred row. */
export function logoSvg(color: string = BRAND.cobalt): string {
  const { width, height, d } = WORDMARK;
  // The mark is drawn at 1.5x the wordmark's cap-height box, with a gap of 0.25 of it.
  const markSize = height * 1.5;
  const gap = height * 0.3;
  const totalW = markSize + gap + width;
  const s = markSize / 64;
  const wordY = (markSize - height) / 2 + height * 0.06;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r(totalW)} ${r(markSize)}" role="img" aria-label="Under Wraps">` +
    `<g transform="scale(${r(s)})">${markBody("full")}</g>` +
    `<path transform="translate(${r(markSize + gap)} ${r(wordY)})" d="${d}" fill="${color}"/>` +
    `</svg>`
  );
}
