import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";

/**
 * A state chip (DESIGN.md "State chips"): white with night ink for someone else's claim ("Marcus
 * has it"), night ink with white and a thin white ring for yours ("Yours"). Bought leads with a
 * check. 7px corners. Fixed colours in both modes: chips sit on cloth.
 */
export function StateChip({
  mine = false,
  bought = false,
  className,
  children,
}: {
  mine?: boolean;
  bought?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex max-w-full items-center gap-[5px] rounded-chip px-[9px] py-[5px] text-meta font-semibold drop-shadow-tag",
        mine
          ? "bg-night-ink text-white shadow-[0_0_0_1.5px_rgb(255_255_255/0.75)]"
          : "bg-white text-night-ink",
        className,
      )}
    >
      {bought && <Icon name="check" size={14} strokeWidth={2.4} />}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
