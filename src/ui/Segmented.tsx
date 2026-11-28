"use client";

import { cx } from "./cx";

/**
 * A segmented control (DESIGN.md "segmented"): a sunk 12px track, the chosen option raised on the
 * surface in 700. Toggle buttons with aria-pressed, one pressed at a time; each at least 44px tall
 * with the track.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx("flex max-w-[420px] gap-1 rounded-track bg-sunk p-1", className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="min-h-11 flex-1 cursor-pointer rounded-[9px] border-0 bg-transparent px-2.5 text-[14.5px] font-medium whitespace-nowrap text-ink-soft aria-pressed:bg-surface aria-pressed:font-bold aria-pressed:text-ink aria-pressed:shadow-seg"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
