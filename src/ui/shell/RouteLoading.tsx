import type { ReactNode } from "react";
import { GiftPile } from "../GiftPile";
import { LoadingStatus, Skeleton, SkeletonTile } from "../Skeleton";
import { Band, SlimBand, SnowSheet } from "./Band";

// What a route's loading.tsx shows on a tap until the page's own shell arrives (#75). Each one
// keeps its page's frame (the band, the column width, where the title sits), so nothing jumps
// when the page replaces it. A page that changes its frame changes its skeleton here too.

/** The column widths the slim-band pages use. */
const COLUMNS = {
  wide: "mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24",
  shopping:
    "mx-auto grid w-full max-w-[760px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6 laptop:pb-24",
  settings: "mx-auto grid w-full max-w-[640px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6",
} as const;

/** A page under the slim band: the back link's place, then `children` (a panel by default). */
export function SlimPageLoading({
  column = "wide",
  back = true,
  children = (
    <LoadingStatus label="Loading">
      <Skeleton className="mt-2 h-64 w-full rounded-panel" />
    </LoadingStatus>
  ),
}: {
  column?: keyof typeof COLUMNS;
  back?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      <SlimBand />
      <main aria-busy="true" data-route-loading="" className={COLUMNS[column]}>
        {back && <Skeleton className="h-11 w-24" />}
        {children}
      </main>
    </>
  );
}

/** A member's list: the slim band and back link, then MemberListSkeleton. */
export function MemberListLoading() {
  return (
    <SlimPageLoading>
      <MemberListSkeleton />
    </SlimPageLoading>
  );
}

/**
 * A member's list while it loads: their bundle and name, then the pile. The member page's own
 * Suspense fallback too. Both take the loaded page's room: the bundle is 104px, as the page draws
 * it (PersonBundle size={104}), and the row keeps the page's gaps.
 */
export function MemberListSkeleton() {
  return (
    <LoadingStatus label="Loading their list">
      <div className="mt-1 mb-[30px] flex items-center gap-4 laptop:mt-2 laptop:mb-11 laptop:gap-[22px]">
        <Skeleton className="size-[104px] shrink-0 rounded-full" />
        <Skeleton className="h-10 w-56" />
      </div>
      <GiftPile label="Loading">
        <SkeletonTile label={null} />
        <SkeletonTile label={null} />
      </GiftPile>
    </LoadingStatus>
  );
}

/** A page under the night-sky band (the account page): a title, then the snow sheet. */
export function BandPageLoading({ sheet }: { sheet?: string }) {
  return (
    <main aria-busy="true" data-route-loading="">
      <Band>
        <div className="grid w-full max-w-[520px] gap-3">
          <span className="block h-11 w-4/5 rounded-chip bg-white/15 motion-safe:animate-pulse" />
        </div>
      </Band>
      <SnowSheet className={sheet}>
        <LoadingStatus label="Loading">
          <Skeleton className="h-64 w-full rounded-panel" />
        </LoadingStatus>
      </SnowSheet>
    </main>
  );
}
