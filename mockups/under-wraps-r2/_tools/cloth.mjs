// Furoshiki primitives shared by every mockup: dye colours, cloth patterns,
// the knot, the tied bundle, and CSS cloth backgrounds.

export const DYES = {
  ai: { bg: "#22305f", fg: "#a9b6de" }, // indigo
  kaki: { bg: "#b9482a", fg: "#efbfa5" }, // persimmon
  matsu: { bg: "#2c5a49", fg: "#a6c9b6" }, // pine
  azuki: { bg: "#6d3044", fg: "#d8a8b5" }, // red bean
  karashi: { bg: "#8c6a1c", fg: "#e2c675" }, // mustard
  sumi: { bg: "#2d2d34", fg: "#a3a2a2" }, // charcoal
  fuji: { bg: "#6c5f9c", fg: "#c6bde4" }, // wisteria
  beni: { bg: "#a3262d", fg: "#e7a19d" }, // berry red
  nando: { bg: "#2a5460", fg: "#9fc3cc" }, // storeroom teal
};

const ring = (cx, cy, bg, fg) =>
  `<circle cx="${cx}" cy="${cy}" r="11.4" fill="${bg}" stroke="${fg}" stroke-width="1"/>` +
  `<circle cx="${cx}" cy="${cy}" r="7.6" fill="none" stroke="${fg}" stroke-width="1"/>` +
  `<circle cx="${cx}" cy="${cy}" r="3.8" fill="none" stroke="${fg}" stroke-width="1"/>`;

export const PATTERNS = {
  // overlapping waves
  seigaiha: (bg, fg) => ({
    w: 24,
    h: 12,
    body:
      `<rect width="24" height="12" fill="${bg}"/>` +
      [
        [12, 0],
        [0, 6],
        [24, 6],
        [12, 12],
        [0, 18],
        [24, 18],
      ]
        .map(([x, y]) => ring(x, y, bg, fg))
        .join(""),
  }),
  // interlocked circles
  shippo: (bg, fg) => ({
    w: 16,
    h: 16,
    body:
      `<rect width="16" height="16" fill="${bg}"/>` +
      [
        [0, 0],
        [16, 0],
        [0, 16],
        [16, 16],
      ]
        .map(
          ([x, y]) =>
            `<circle cx="${x}" cy="${y}" r="11.31" fill="none" stroke="${fg}" stroke-width="1"/>`,
        )
        .join("") +
      `<circle cx="8" cy="8" r="1.1" fill="${fg}"/><circle cx="0" cy="0" r="1.1" fill="${fg}"/><circle cx="16" cy="0" r="1.1" fill="${fg}"/><circle cx="0" cy="16" r="1.1" fill="${fg}"/><circle cx="16" cy="16" r="1.1" fill="${fg}"/>`,
  }),
  // scales
  uroko: (bg, fg) => ({
    w: 14,
    h: 12,
    body: `<rect width="14" height="12" fill="${bg}"/><path d="M0 12 7 0l7 12Z" fill="${fg}" opacity=".82"/>`,
  }),
  // check
  ichimatsu: (bg, fg) => ({
    w: 14,
    h: 14,
    body: `<rect width="14" height="14" fill="${bg}"/><rect width="7" height="7" fill="${fg}" opacity=".8"/><rect x="7" y="7" width="7" height="7" fill="${fg}" opacity=".8"/>`,
  }),
  // fawn dots
  kanoko: (bg, fg) => ({
    w: 10,
    h: 10,
    body: `<rect width="10" height="10" fill="${bg}"/><circle cx="2.5" cy="2.5" r="1.25" fill="${fg}"/><circle cx="7.5" cy="7.5" r="1.25" fill="${fg}"/>`,
  }),
  // stripes
  shima: (bg, fg) => ({
    w: 9,
    h: 9,
    body: `<rect width="9" height="9" fill="${bg}"/><rect width="1.8" height="9" fill="${fg}" opacity=".9"/><rect x="4.6" width=".7" height="9" fill="${fg}" opacity=".7"/>`,
  }),
  // rising steam
  tatewaku: (bg, fg) => ({
    w: 16,
    h: 24,
    body:
      `<rect width="16" height="24" fill="${bg}"/>` +
      `<path d="M4 0C0 6 0 6 4 12s4 6 0 12M12 0c4 6 4 6 0 12s-4 6 0 12" fill="none" stroke="${fg}" stroke-width="1.1"/>`,
  }),
};

export const clothId = (pattern, dye) => `c-${pattern}-${dye}`;

/** Hidden <svg> holding every pattern, plus the shared shading gradients. */
export function defsInner(scale = 1, used = null) {
  let out = "";
  for (const [p, make] of Object.entries(PATTERNS))
    for (const [d, { bg, fg }] of Object.entries(DYES)) {
      if (used && !used.has(`${p}-${d}`)) continue;
      const t = make(bg, fg);
      out += `<pattern id="${clothId(p, d)}" width="${t.w}" height="${t.h}" patternUnits="userSpaceOnUse" patternTransform="scale(${scale})">${t.body}</pattern>`;
    }
  out +=
    `<linearGradient id="sh-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".26"/></linearGradient>` +
    `<radialGradient id="sh-knot" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></radialGradient>` +
    `<linearGradient id="sh-earl" x1="0" y1="0" x2="1" y2="1"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>` +
    `<linearGradient id="sh-earr" x1="1" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>`;
  return out;
}

export function defs(scale = 1, used = null) {
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${defsInner(scale, used)}</defs></svg>`;
}

const EAR_L = "M35 31C24 29 10 20 4 4c15 2 28 9 37 21Z";
const EAR_R = "M45 31c11-2 25-11 31-27-15 2-28 9-37 21Z";

let SEASON = true;
/** Turn the winter layer (the sprig tucked beside each knot) on or off. */
export const setSeason = (on) => (SEASON = on);

// A pine sprig with two berries, tucked in beside the knot.
function sprig() {
  let needles = "";
  for (let i = 0; i < 9; i++) {
    const t = 0.16 + i * 0.095;
    const x = (4 + t * 36).toFixed(1);
    const y = (21 - t * 17 - Math.sin(t * 3) * 1.5).toFixed(1);
    const l = 7.5 - i * 0.45;
    needles += `M${x} ${y}l${(l * 0.25).toFixed(1)} ${(-l).toFixed(1)}M${x} ${y}l${(l * 0.95).toFixed(1)} ${(l * 0.42).toFixed(1)}`;
  }
  return (
    `<g transform="translate(-3.8 3.8) rotate(-14 21 12.4) scale(.95)">` +
    `<path d="M3 22C13 19 26 12 41 4" fill="none" stroke="#1f4a37" stroke-width="1.5" stroke-linecap="round"/>` +
    `<path d="${needles}" fill="none" stroke="#8fc3a2" stroke-width="1.25" stroke-linecap="round"/>` +
    `<circle cx="6" cy="20" r="3.1" fill="#d13a3f"/><circle cx="11.5" cy="23" r="2.6" fill="#b82a31"/><circle cx="5" cy="19" r=".9" fill="#fff" opacity=".7"/></g>`
  );
}

/** Knot and two ears, 80x44. In season, a pine sprig is tucked in beside the knot. */
export function knotParts(fill, season = SEASON) {
  return (
    `<path d="${EAR_L}" fill="${fill}"/><path d="${EAR_L}" fill="url(#sh-earl)"/>` +
    `<path d="${EAR_R}" fill="${fill}"/><path d="${EAR_R}" fill="url(#sh-earr)"/>` +
    `<ellipse cx="40" cy="31.5" rx="11" ry="8.6" fill="${fill}"/><ellipse cx="40" cy="31.5" rx="11" ry="8.6" fill="url(#sh-knot)"/>` +
    `<path d="M33.5 29.5c3.5 4 9.5 4 13 0" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.1" stroke-linecap="round"/>` +
    (season ? sprig() : "")
  );
}

export function knot(pattern, dye, cls = "knot") {
  return `<svg class="${cls}" viewBox="0 0 80 44" aria-hidden="true">${knotParts(`url(#${clothId(pattern, dye)})`)}</svg>`;
}

const BODY = "M23 47c0-7 9-10 37-10s37 3 37 10l5 48c1 11-8 15-42 15s-43-4-42-15Z";

/** A tied furoshiki bundle, 120x120. */
export function bundle(pattern, dye, cls = "bundle") {
  const fill = `url(#${clothId(pattern, dye)})`;
  return (
    `<svg class="${cls}" viewBox="0 0 120 120" aria-hidden="true">` +
    `<ellipse cx="60" cy="111" rx="41" ry="4.5" fill="#000" opacity=".13"/>` +
    `<path d="${BODY}" fill="${fill}"/><path d="${BODY}" fill="url(#sh-body)"/>` +
    `<path d="M60 40C50 58 35 77 19 93M60 40c10 18 25 37 41 53" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="1.3"/>` +
    `<path d="M58.5 42C49 59 35 76 20 90M61.5 42c9.5 17 23.5 34 38.5 48" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="1"/>` +
    `<g transform="translate(20 6)">${knotParts(fill)}</g>` +
    `</svg>`
  );
}

/** One-colour bundle silhouette for marks and icons, 120x120. */
export function bundleGlyph(cls = "glyph") {
  return (
    `<svg class="${cls}" viewBox="0 0 120 120" aria-hidden="true" fill="currentColor">` +
    `<path d="${BODY}"/><g transform="translate(20 6)"><path d="${EAR_L}"/><path d="${EAR_R}"/><ellipse cx="40" cy="31.5" rx="11" ry="8.6"/></g></svg>`
  );
}

/** CSS classes `.cloth-<pattern>-<dye>` that paint an HTML box as cloth. */
export function clothCss(scale = 1, used = null) {
  let css = "";
  for (const [p, make] of Object.entries(PATTERNS))
    for (const [d, { bg, fg }] of Object.entries(DYES)) {
      if (used && !used.has(`${p}-${d}`)) continue;
      const t = make(bg, fg);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${t.w}" height="${t.h}" viewBox="0 0 ${t.w} ${t.h}">${t.body}</svg>`;
      css += `.cloth-${p}-${d}{background:${bg} url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0/${t.w * scale}px ${t.h * scale}px}\n`;
    }
  return css;
}

export const BODY_PATH = BODY;
