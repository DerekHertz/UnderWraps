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

/** A loading tile: a pale bundle shape with a blank tag, the same footprint as a small gift. */
export function SkeletonTile({ label = "Loading wishes" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} data-size="s" className="relative h-full w-full">
      <span
        aria-hidden="true"
        className="absolute inset-x-[2%] top-10 bottom-0 rounded-[46px_46px_26px_26px/40px_40px_22px_22px] bg-line motion-safe:animate-pulse"
      />
      <span
        aria-hidden="true"
        className="absolute inset-x-2.5 bottom-2.5 flex flex-col gap-2 rounded-b-chip bg-surface px-3 pt-4 pb-3 [clip-path:polygon(12px_0,calc(100%-12px)_0,100%_12px,100%_100%,0_100%,0_12px)]"
      >
        <Skeleton className="h-3.5 w-4/5" />
        <Skeleton className="h-3.5 w-3/5" />
        <Skeleton className="mt-1 h-4.5 w-12" />
      </span>
    </div>
  );
}
