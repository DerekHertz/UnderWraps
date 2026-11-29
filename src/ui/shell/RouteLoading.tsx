import type { ReactNode } from "react";
import { cx } from "../cx";
import { LoadingStatus, Skeleton } from "../Skeleton";
import { Band, SlimBand, SnowSheet } from "./Band";

// What a page shows while its data loads (#75): its route's loading.tsx on a tap, and its own
// Suspense fallback on a first load. Each keeps its page's frame (the band, the sheet, where the
// title and the pile sit), so nothing jumps when the page replaces it, and each is a loading status
// named for what is coming. A page that changes its frame changes its skeleton here too.

/** A pale bar on the band, as tall as a line of `children` set in the surrounding text style. */
function BandBar({ children }: { children: string }) {
  return (
    <span className="rounded-chip bg-white/15 text-transparent motion-safe:animate-pulse">
      {children}
    </span>
  );
}

/** The back link's place on the band: its 44px row, without a link to tab to. */
export function BackPlaceholder() {
  return (
    <span aria-hidden="true" className="band-back">
      <BandBar>{"← Family"}</BandBar>
    </span>
  );
}

/**
 * The band's title row: a line of display type, and a line of the band's sub text under it. `name`
 * for a person's name, which has a box of its own height (`.band-name`, shell.css).
 */
export function BandTitleSkeleton({ sub = true, name = false }: { sub?: boolean; name?: boolean }) {
  return (
    <div className="band-row" aria-hidden="true">
      <div className={name ? "band-name-box" : "min-w-0"}>
        <p className={cx("mt-1.5 font-display font-bold", name ? "band-name" : "text-h1")}>
          <BandBar>Ann Lindqvist</BandBar>
        </p>
        {sub && (
          <p className="band-sub">
            <BandBar>3 wishes · 2 still open</BandBar>
          </p>
        )}
      </div>
    </div>
  );
}

/** Bundles on the pile: 2 columns on a phone, auto-fill at 212px on desktop (bundle.css). */
function PileSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="pile" data-skeleton="pile">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="aspect-square rounded-[18px_18px_26px_26px]" />
      ))}
    </div>
  );
}

/**
 * A line of caption text with the lock's 17px beside it, as `.secret` sets it. `name` for a note
 * that names a person, which holds two lines on a phone (`.secret-name`, bundle.css).
 */
function SecretSkeleton({ children, name = false }: { children: string; name?: boolean }) {
  return (
    <p className={cx("secret", name && "secret-name")}>
      <span className="size-[17px]" />
      <span className="rounded-chip bg-line text-transparent motion-safe:animate-pulse">
        {children}
      </span>
    </p>
  );
}

/**
 * A member's list while it loads (the member page's loading.tsx and its own fallback): the band
 * with the back link and their name, then the filter, its counts and the note, then the pile.
 * Every viewer's pile starts where this one does: the creator's Remove from family sits in the back
 * link's row (Band's `action`), so it adds no height.
 */
export function MemberListSkeleton() {
  return (
    <LoadingStatus label="Loading their list">
      <Band back={<BackPlaceholder />}>
        <BandTitleSkeleton name />
      </Band>
      <SnowSheet>
        <div className="pile-toolbar" aria-hidden="true">
          <Skeleton className="h-[52px] w-[300px] max-w-full rounded-track" />
          <SecretSkeleton name>Ann can’t see any of the wrapping.</SecretSkeleton>
        </div>
        <PileSkeleton />
      </SnowSheet>
    </LoadingStatus>
  );
}

/**
 * A list you edit while it loads (My list, and a kid's for their keeper): the band with the title
 * and Add a wish, the note and Add from links, then the pile. `back` for a kid's (back to Kids).
 */
export function ListEditorSkeleton({ label, back = false }: { label: string; back?: boolean }) {
  return (
    <LoadingStatus label={label}>
      <Band back={back ? <BackPlaceholder /> : undefined}>
        <div className="band-row" aria-hidden="true">
          <div className="min-w-0">
            <p className="mt-1.5 font-display text-h1 font-bold">
              <BandBar>My list</BandBar>
            </p>
            <p className="band-sub">
              <BandBar>3 wishes, in your cloth</BandBar>
            </p>
          </div>
          <span className="block h-[46px] w-40 rounded-control bg-white/15 motion-safe:animate-pulse" />
        </div>
      </Band>
      <SnowSheet>
        <div className="pile-toolbar" aria-hidden="true">
          <SecretSkeleton>Nobody sees who’s getting what.</SecretSkeleton>
          <Skeleton className="h-11 w-40 rounded-control" />
        </div>
        <PileSkeleton count={4} />
      </SnowSheet>
    </LoadingStatus>
  );
}

/** A white panel of people's rows (shopping's gifts, kids), each a bundle beside two lines. */
function RowsPanel({ rows, head }: { rows: number; head?: boolean }) {
  return (
    <div className="rounded-panel bg-surface shadow-panel [&>*+*]:border-t [&>*+*]:border-line">
      {head && (
        <div className="flex items-center gap-3 rounded-t-panel bg-sunk py-2.5 pr-2.5 pl-3">
          <Skeleton className="size-12 shrink-0 rounded-full" />
          <Skeleton className="h-6 w-40" />
        </div>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3.5 px-3.5 py-3">
          <Skeleton className="size-[76px] shrink-0 rounded-[14px_14px_20px_20px]" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-4 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The column of a page whose sheet has a 340px right rail on desktop (shopping, kids). */
export const RAIL_SHEET =
  "grid gap-[30px] laptop:grid-cols-[minmax(0,1fr)_340px] laptop:items-start laptop:gap-10";

/**
 * My shopping list's sheet while it loads: the totals (first on a phone, the right rail on
 * desktop), then a panel per person, each headed by a strip of their cloth.
 */
export function ShoppingSkeleton() {
  return (
    <LoadingStatus
      label="Loading your shopping list"
      className={cx(RAIL_SHEET, "laptop:col-span-2")}
    >
      <div className="laptop:col-start-2 laptop:row-start-1">
        <Skeleton className="h-28 w-full rounded-panel" />
      </div>
      <div className="grid gap-[30px] laptop:col-start-1 laptop:row-start-1">
        <RowsPanel head rows={2} />
        <RowsPanel head rows={1} />
      </div>
    </LoadingStatus>
  );
}

/** Kids I manage while it loads: the heading and a panel of kids' rows, the Add a kid rail. */
export function KidsSkeleton() {
  return (
    <LoadingStatus label="Loading your kids" className={cx(RAIL_SHEET, "laptop:col-span-2")}>
      <div className="grid content-start gap-3">
        <Skeleton className="h-8 w-36" />
        <RowsPanel rows={2} />
      </div>
      <Skeleton className="h-56 w-full rounded-panel" />
    </LoadingStatus>
  );
}

/**
 * A page under the night-sky band with a back link and a title: the band, then `children`, all in
 * a loading status named `label`.
 */
export function BandPageLoading({
  label,
  title,
  sub = false,
  back = true,
  sheet,
  children,
}: {
  label: string;
  /** The page's own title when it is fixed, else a placeholder for it. */
  title?: ReactNode;
  sub?: boolean;
  back?: boolean;
  sheet?: string;
  children: ReactNode;
}) {
  return (
    <main aria-busy="true" data-route-loading="">
      <LoadingStatus label={label}>
        <Band back={back ? <BackPlaceholder /> : undefined}>
          {title ?? <BandTitleSkeleton sub={sub} />}
        </Band>
        <SnowSheet className={sheet}>{children}</SnowSheet>
      </LoadingStatus>
    </main>
  );
}

/** The column widths the slim-band pages use. */
const COLUMNS = {
  settings: "mx-auto grid w-full max-w-[640px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6",
} as const;

/**
 * A page under the slim band (family settings): the back link's place, then `children`, in a
 * loading status named `label`.
 */
export function SlimPageLoading({
  label,
  column = "settings",
  children,
}: {
  label: string;
  column?: keyof typeof COLUMNS;
  children: ReactNode;
}) {
  return (
    <>
      <SlimBand />
      <main aria-busy="true" data-route-loading="">
        <LoadingStatus label={label} className={COLUMNS[column]}>
          <Skeleton className="h-11 w-24" />
          {children}
        </LoadingStatus>
      </main>
    </>
  );
}
