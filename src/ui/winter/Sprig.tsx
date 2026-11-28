import { cx } from "../cx";
import { SprigShapes } from "../cloth/PersonBundle";

/** The winter layer's pine sprig on its own, for knots drawn in CSS (the wish tile, until #71). */
export function Sprig({ className }: { className?: string }) {
  return (
    <svg
      className={cx("sprig xmas", className)}
      viewBox="0 0 44 28"
      aria-hidden="true"
      focusable="false"
    >
      <SprigShapes />
    </svg>
  );
}
