import { cx } from "../cx";
import { BUNDLE_BODY, EAR_L, EAR_R } from "./cloth";

/**
 * The mark: the flat bundle silhouette of the app icon (src/brand/icon.svg) in currentColor.
 * Decorative: the wordmark beside it names the app.
 */
export function Mark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={cx("shrink-0", className)}
    >
      <path d={BUNDLE_BODY} />
      <g transform="translate(20 6)">
        <path d={EAR_L} />
        <path d={EAR_R} />
        <ellipse cx="40" cy="31.5" rx="11" ry="8.6" />
      </g>
    </svg>
  );
}
