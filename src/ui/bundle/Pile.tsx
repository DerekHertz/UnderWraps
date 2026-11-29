import type { CSSProperties, ReactNode } from "react";
import { clothBackground, type Cloth } from "../cloth/cloth";
import { cx } from "../cx";

/**
 * The pile of wish bundles (DESIGN.md "Layout"): two columns on a phone with 36px between rows for
 * the knots, `repeat(auto-fill, minmax(212px, 1fr))` on desktop. Children are bundles (each its own
 * <li>); `after` sits in the grid after them but outside the list, like the owner's Add tile.
 *
 * The list owner's cloth is set once here, as --cloth-bg, and every bundle in it wears it unless it
 * is tied in someone else's.
 */
export function Pile({
  label,
  cloth,
  after,
  className,
  children,
}: {
  label: string;
  cloth: Cloth;
  after?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const style = { "--cloth-bg": clothBackground(cloth) } as CSSProperties;
  return (
    <div className={cx("pile", className)} style={style}>
      {/* role="list" restores list semantics that Safari drops when list-style is none. */}
      <ul role="list" aria-label={label} className="contents">
        {children}
      </ul>
      {after}
    </div>
  );
}
