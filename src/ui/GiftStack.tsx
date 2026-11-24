import type { CSSProperties } from "react";
import { cx } from "./cx";
import { clothClass, type Cloth } from "./gift";
import { Sprig } from "./season/decor";

type Placed = { cloth: Cloth; w: number; h: number; x: number; y: number; r: number; k: number };

// From the join mockup (#1): four bundles leaning on each other.
const GIFTS: Placed[] = [
  { cloth: "wave", w: 156, h: 124, x: 0, y: 0, r: -5, k: 78 },
  { cloth: "lattice", w: 122, h: 150, x: 136, y: -30, r: 4, k: 70 },
  { cloth: "rings", w: 112, h: 102, x: 40, y: -112, r: -3, k: 62 },
  { cloth: "cloud", w: 94, h: 96, x: 238, y: 8, r: 7, k: 56 },
];

/** A decorative heap of wrapped gifts (sign-in art). Hidden from assistive tech. */
export function GiftStack({ className }: { className?: string }) {
  return (
    <div className={cx("stack", className)} aria-hidden="true">
      {GIFTS.map((g) => (
        <div
          key={g.cloth}
          className={cx("gift", clothClass(g.cloth))}
          style={
            {
              "--w": `${g.w}px`,
              "--h": `${g.h}px`,
              "--x": `${g.x}px`,
              "--y": `${g.y}px`,
              "--r": `${g.r}deg`,
              "--k": `${g.k}px`,
            } as CSSProperties
          }
        >
          <span className="cloth">
            <i className="base" />
          </span>
          <span className="knot">
            <i className="ear ear-l" />
            <i className="ear ear-r" />
            <i className="nub" />
            <Sprig />
          </span>
        </div>
      ))}
    </div>
  );
}
