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
