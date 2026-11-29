import type { ReactNode } from "react";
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

/**
 * Placeholders standing in for part of a page while it loads, named `label` ("Loading your shopping
 * list"). Every Suspense fallback a person sees sits in one, so a screen reader finds a loading
 * status there instead of silence (#75).
 */
export function LoadingStatus({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-label={label} data-loading="" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** One panel's placeholder (`className` sizes it), in a LoadingStatus named `label`. */
export function PanelLoading({
  label,
  className = "h-64 w-full rounded-panel",
}: {
  label: string;
  className?: string;
}) {
  return (
    <LoadingStatus label={label} className="w-full">
      <Skeleton className={className} />
    </LoadingStatus>
  );
}

/**
 * A loading tile: a pale bundle shape with a blank tag, the same footprint as a small gift. On its
 * own it announces `label`; inside a LoadingStatus, pass `label={null}` so it stays quiet.
 */
export function SkeletonTile({ label = "Loading wishes" }: { label?: string | null }) {
  const status = label === null ? { "aria-hidden": true } : { role: "status", "aria-label": label };
  return (
    <div {...status} data-size="s" className="relative h-full w-full">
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
