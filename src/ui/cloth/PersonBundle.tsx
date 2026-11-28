import { useId } from "react";
import { cx } from "../cx";
import { BUNDLE_BODY, EAR_L, EAR_R, SPRIG_NEEDLES, clothFor, clothTile, type Cloth } from "./cloth";

// The drawing is `bundle()` in mockups/under-wraps-r2/_tools/cloth.mjs. A family home shows twenty
// bundles and each is sent twice (HTML and the RSC payload), so what every bundle shares, its
// outline, shading and sprig, lives once in <BundleSprite>, as the mockups' defs block does. A bundle
// itself is one element holding only its own cloth. Don't turn this markup back into JSX: a React
// element per path made /sign-in 3.5x heavier and the server twice as slow.

const KNOT = `<ellipse cx="40" cy="31.5" rx="11" ry="8.6"`;

const SPRIG =
  `<path d="M3 22C13 19 26 12 41 4" fill="none" stroke="#1f4a37" stroke-width="1.5" stroke-linecap="round"/>` +
  `<path d="${SPRIG_NEEDLES}" fill="none" stroke="#8fc3a2" stroke-width="1.25" stroke-linecap="round"/>` +
  `<circle cx="6" cy="20" r="3.1" fill="#d13a3f"/><circle cx="11.5" cy="23" r="2.6" fill="#b82a31"/><circle cx="5" cy="19" r=".9" fill="#fff" opacity=".7"/>`;

const SPRITE =
  `<defs>` +
  `<linearGradient id="uw-sh-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".26"/></linearGradient>` +
  `<radialGradient id="uw-sh-knot" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></radialGradient>` +
  `<linearGradient id="uw-sh-earl" x1="0" y1="0" x2="1" y2="1"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>` +
  `<linearGradient id="uw-sh-earr" x1="1" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>` +
  // Painted in the order of the mockup: body, its shade and folds, then each ear and the knot, each
  // followed by its own shade. The cloth fill is inherited from the <use> that places them.
  `<path id="uw-body" d="${BUNDLE_BODY}"/>` +
  `<g id="uw-body-shade"><path d="${BUNDLE_BODY}" fill="url(#uw-sh-body)"/>` +
  `<path d="M60 40C50 58 35 77 19 93M60 40c10 18 25 37 41 53" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="1.3"/>` +
  `<path d="M58.5 42C49 59 35 76 20 90M61.5 42c9.5 17 23.5 34 38.5 48" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="1"/></g>` +
  `<g id="uw-knot"><path d="${EAR_L}"/><path d="${EAR_L}" fill="url(#uw-sh-earl)"/>` +
  `<path d="${EAR_R}"/><path d="${EAR_R}" fill="url(#uw-sh-earr)"/>` +
  `${KNOT}/>${KNOT} fill="url(#uw-sh-knot)"/>` +
  `<path d="M33.5 29.5c3.5 4 9.5 4 13 0" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.1" stroke-linecap="round"/></g>` +
  `<g id="uw-sprig">${SPRIG}</g>` +
  `</defs>`;

/**
 * The parts every bundle shares. The root layout renders it once, first in <body>. Zero-sized, not
 * display: none, which would stop browsers painting the gradients it defines.
 */
export function BundleSprite() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      className="absolute"
      dangerouslySetInnerHTML={{ __html: SPRITE }}
    />
  );
}

/**
 * A person's bundle: a furoshiki tied in their cloth, standing in for an avatar. Decorative: the
 * person's name is always written beside it. The pine sprig tucked in beside the knot is part of the
 * winter layer (.xmas). Needs <BundleSprite> on the page.
 */
export function PersonBundle({
  memberId,
  cloth = clothFor(memberId ?? ""),
  size = 56,
  className,
}: {
  memberId?: string;
  cloth?: Cloth;
  /** Rendered width and height in px (34–148 in the design). */
  size?: number;
  className?: string;
}) {
  // Its own pattern id: a shared one would point at whichever copy comes first, maybe a hidden one.
  const id = useId().replace(/[^\w-]/g, "");
  const tile = clothTile(cloth);
  const html =
    `<pattern id="${id}" width="${tile.w}" height="${tile.h}" patternUnits="userSpaceOnUse">${tile.body}</pattern>` +
    `<ellipse cx="60" cy="111" rx="41" ry="4.5" fill="#000" opacity=".13"/>` +
    `<g fill="url(#${id})"><use href="#uw-body"/><use href="#uw-body-shade"/><use href="#uw-knot" x="20" y="6"/></g>` +
    `<use class="xmas" href="#uw-sprig" transform="translate(16.2 9.8) rotate(-14 21 12.4) scale(.95)"/>`;
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-cloth={`${cloth.pattern}-${cloth.dye}`}
      className={cx("bundle shrink-0 overflow-visible", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** The winter layer's pine sprig on its own, for knots drawn in CSS (the wish tile, until #71). */
export function Sprig({ className }: { className?: string }) {
  return (
    <svg
      className={cx("sprig xmas", className)}
      viewBox="0 0 44 28"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: `<use href="#uw-sprig"/>` }}
    />
  );
}
