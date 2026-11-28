import { useId } from "react";
import { cx } from "@/ui/cx";
import { BODY, markShapes, type Detail } from "./mark";

/**
 * The Under Wraps mark, drawn inline from src/brand/mark.ts. Decorative: it always sits next to the
 * name, so it is hidden from assistive tech.
 */
export function BrandMark({ detail = "full", className }: { detail?: Detail; className?: string }) {
  const clip = `uw-cloth-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={cx("shrink-0", className)}
    >
      <defs>
        <clipPath id={clip}>
          <path d={BODY} />
        </clipPath>
      </defs>
      {markShapes(detail).map((s, i) => (
        <path
          key={i}
          d={s.d}
          fill={s.stroke ? "none" : s.fill}
          stroke={s.stroke}
          strokeWidth={s.strokeWidth}
          strokeLinecap={s.stroke ? "round" : undefined}
          opacity={s.opacity}
          clipPath={s.clip ? `url(#${clip})` : undefined}
        />
      ))}
    </svg>
  );
}
