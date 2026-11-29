import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";

/**
 * A state chip (DESIGN.md "State chips"): the chip colour (white by day, snow-white at night) with
 * its ink for someone else's claim ("Marcus has it"), night ink with white and a thin white ring for
 * yours ("Yours", "You + 2 chipping in"). Bought leads with a check. 7px corners. Opaque, so its
 * text contrast doesn't depend on the cloth under it (tokens.test.ts checks every dye anyway).
 */
export function StateChip({
  mine = false,
  bought = false,
  className,
  children,
  ...rest
}: {
  mine?: boolean;
  bought?: boolean;
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLSpanElement>, "children">) {
  return (
    <span
      className={cx(
        "state-chip inline-flex max-w-full items-center gap-[5px] rounded-chip px-[9px] py-[5px] text-meta font-semibold drop-shadow-tag",
        mine
          ? "bg-night-ink text-white shadow-[0_0_0_1.5px_rgb(255_255_255/0.75)]"
          : "bg-chip text-chip-ink",
        className,
      )}
      data-mine={mine ? "" : undefined}
      {...rest}
    >
      {bought && <Icon name="check" size={14} strokeWidth={2.4} />}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
