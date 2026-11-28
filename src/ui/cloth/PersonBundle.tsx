import { useId } from "react";
import { cx } from "../cx";
import { BUNDLE_BODY, EAR_L, EAR_R, SPRIG_NEEDLES, clothFor, clothTile, type Cloth } from "./cloth";

/**
 * A person's bundle: a furoshiki tied in their cloth, standing in for an avatar (`bundle()` in
 * mockups/under-wraps-r2/_tools/cloth.mjs). Decorative: the person's name is always written beside
 * it. Each instance carries its own defs under ids from useId, so any number can share a page and
 * none depends on another being rendered.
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
  const id = useId().replace(/[^\w-]/g, "");
  const tile = clothTile(cloth);
  const fill = `url(#${id}c)`;
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-cloth={`${cloth.pattern}-${cloth.dye}`}
      className={cx("bundle shrink-0 overflow-visible", className)}
    >
      <defs>
        <pattern
          id={`${id}c`}
          width={tile.w}
          height={tile.h}
          patternUnits="userSpaceOnUse"
          dangerouslySetInnerHTML={{ __html: tile.body }}
        />
        <KnotShading id={id} />
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".1" />
          <stop offset=".45" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".26" />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="111" rx="41" ry="4.5" fill="#000" opacity=".13" />
      <path d={BUNDLE_BODY} fill={fill} />
      <path d={BUNDLE_BODY} fill={`url(#${id}b)`} />
      <path
        d="M60 40C50 58 35 77 19 93M60 40c10 18 25 37 41 53"
        fill="none"
        stroke="#000"
        strokeOpacity=".2"
        strokeWidth="1.3"
      />
      <path
        d="M58.5 42C49 59 35 76 20 90M61.5 42c9.5 17 23.5 34 38.5 48"
        fill="none"
        stroke="#fff"
        strokeOpacity=".14"
        strokeWidth="1"
      />
      <g transform="translate(20 6)">
        <KnotParts id={id} fill={fill} />
      </g>
    </svg>
  );
}

/** The shading gradients a knot needs, under `id`-prefixed ids. Place inside <defs>. */
export function KnotShading({ id }: { id: string }) {
  return (
    <>
      <radialGradient id={`${id}k`} cx=".5" cy=".35" r=".75">
        <stop offset="0" stopColor="#fff" stopOpacity=".12" />
        <stop offset="1" stopColor="#000" stopOpacity=".3" />
      </radialGradient>
      <linearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="1">
        <stop offset=".3" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity=".34" />
      </linearGradient>
      <linearGradient id={`${id}r`} x1="1" y1="0" x2="0" y2="1">
        <stop offset=".3" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity=".34" />
      </linearGradient>
    </>
  );
}

/** Knot and two ears in an 80x44 box, with the winter sprig tucked in beside the knot. */
export function KnotParts({ id, fill }: { id: string; fill: string }) {
  return (
    <>
      <path d={EAR_L} fill={fill} />
      <path d={EAR_L} fill={`url(#${id}l)`} />
      <path d={EAR_R} fill={fill} />
      <path d={EAR_R} fill={`url(#${id}r)`} />
      <ellipse cx="40" cy="31.5" rx="11" ry="8.6" fill={fill} />
      <ellipse cx="40" cy="31.5" rx="11" ry="8.6" fill={`url(#${id}k)`} />
      <path
        d="M33.5 29.5c3.5 4 9.5 4 13 0"
        fill="none"
        stroke="#000"
        strokeOpacity=".28"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <PineSprig />
    </>
  );
}

/**
 * A pine sprig with two berries, angled out to the left of the knot. Part of the winter layer
 * (.xmas), so the season switch removes it.
 */
export function PineSprig() {
  return (
    <g className="xmas" transform="translate(-3.8 3.8) rotate(-14 21 12.4) scale(.95)">
      <SprigShapes />
    </g>
  );
}

/** The sprig itself, in the knot's 80x44 coordinates before it is angled in. */
export function SprigShapes() {
  return (
    <>
      <path
        d="M3 22C13 19 26 12 41 4"
        fill="none"
        stroke="#1f4a37"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d={SPRIG_NEEDLES}
        fill="none"
        stroke="#8fc3a2"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <circle cx="6" cy="20" r="3.1" fill="#d13a3f" />
      <circle cx="11.5" cy="23" r="2.6" fill="#b82a31" />
      <circle cx="5" cy="19" r=".9" fill="#fff" opacity=".7" />
    </>
  );
}
