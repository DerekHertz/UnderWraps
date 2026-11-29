import { cx } from "./cx";

/** A placeholder block. It breathes gently, and holds still under reduced motion. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx("block rounded-chip bg-line motion-safe:animate-pulse", className)}
    />
  );
}
