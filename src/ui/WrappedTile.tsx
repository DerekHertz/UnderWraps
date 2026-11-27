"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ButtonLink } from "./Button";
import { visibleClaim, type MemberViewer, type OwnerViewer } from "./claim";
import { cx } from "./cx";
import { clothClass, clothFor, formatPrice, shortName, sizeForPrice } from "./gift";
import { Icon } from "./icons";
import { prefersReducedMotion, UNWRAP_MS } from "./motion";
import { ProductImage } from "./ProductImage";
import { closeGift, finishUntie, openGift, useOpenStage } from "./openGift";
import { Sprig } from "./season/decor";
import { Sheet } from "./Sheet";
import { ClaimTag, GroupTag, PriorityTag } from "./Tag";

/** What the tile shows about a wish. No claim data lives here: that comes with the viewer. */
export type GiftDisplay = {
  id: string;
  title: string;
  /** Whole cents. null when the wish has no price. */
  priceCents: number | null;
  store?: string;
  note?: string;
  url?: string;
  /** The product's picture, hot-linked. Shown on the tag and in the detail when it loads. */
  imageUrl?: string;
  /** The owner flagged it as a top wish. */
  priority?: boolean;
};

export type WrappedTileProps = {
  item: GiftDisplay;
  /** Whose list this is, as the family calls them ("Aunt Dee"). */
  ownerName: string;
} & (
  | {
      /** The owner sees their own wish with no claim info, ever, so there's nothing to pass. */
      viewer: OwnerViewer;
      claimSlot?: never;
    }
  | {
      viewer: MemberViewer;
      /** The claim / unclaim control for the detail (#9). */
      claimSlot?: ReactNode;
    }
);

/**
 * wrapped: tied up on the pile. untying: the 600ms untie is playing. untied: laid open behind the
 * detail. With reduced motion the tile never leaves "wrapped": the detail just fades in.
 */
type Phase = "wrapped" | "untying" | "untied";

/**
 * The signature furoshiki tile: a cloth bundle with a knot and a hanging gift tag. Click, Enter or
 * Space unties it and opens the detail (bottom sheet on phone, dialog on laptop).
 */
export function WrappedTile(props: WrappedTileProps) {
  const { item, ownerName, viewer } = props;
  const claimSlot = viewer.role === "member" ? props.claimSlot : undefined;
  // One gift open per page (./openGift): tapping another mid-untie puts this one back on the pile.
  const key = useId();
  const stage = useOpenStage(key);
  const phase: Phase = stage === "untying" || stage === "untied" ? stage : "wrapped";
  const detailOpen = stage === "untied" || stage === "revealed";
  const buttonRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const titleId = `${key}title`;

  const cloth = clothFor(item.id);
  const claim = visibleClaim(viewer);
  const price = item.priceCents === null ? null : formatPrice(item.priceCents);

  useEffect(() => {
    if (stage !== "untying") return;
    const timer = window.setTimeout(() => finishUntie(key), UNWRAP_MS);
    return () => window.clearTimeout(timer);
  }, [stage, key]);

  useEffect(() => () => closeGift(key), [key]);

  // Runs after the Sheet's own effect has closed the <dialog>; while it is modal the tile is inert.
  useEffect(() => {
    if (detailOpen || !returnFocus.current) return;
    returnFocus.current = false;
    buttonRef.current?.focus();
  }, [detailOpen]);

  function open() {
    if (stage) return;
    openGift(key, prefersReducedMotion() ? "revealed" : "untying");
  }

  function close() {
    returnFocus.current = true;
    closeGift(key);
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        className={cx("gift", clothClass(cloth))}
        data-size={sizeForPrice(item.priceCents)}
        data-cloth={cloth}
        data-state={phase}
        data-viewer={viewer.role}
        data-claim={viewer.role === "member" ? viewer.claim.status : undefined}
        data-bought={claim?.bought ? "" : undefined}
        data-priority={item.priority ? "" : undefined}
        onClick={open}
      >
        <span className="cloth" aria-hidden="true">
          <i className="base" />
          <i className="flap f-t" />
          <i className="flap f-r" />
          <i className="flap f-b" />
          <i className="flap f-l" />
        </span>
        <span className="inside" aria-hidden="true">
          {item.store && <span className="in-store">{item.store}</span>}
          <span className="in-title">{item.title}</span>
          {price && <span className="in-price">{price}</span>}
        </span>
        <span className="string" aria-hidden="true" />
        <span className="knot" aria-hidden="true">
          <i className="ear ear-l" />
          <i className="ear ear-r" />
          <i className="nub" />
          <Sprig />
        </span>
        <svg
          className="wind"
          viewBox="0 0 200 200"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M-14 84c40-6 74 2 104-2s44-20 34-28-20 2-12 10" />
          <path d="M-8 126c46 4 90-2 122 4s36 22 22 26-16-8-6-12" />
        </svg>
        {/* The tag carries all the copy, and its text is the button's accessible name. The {" "}
            separators keep words apart for screen readers; flex layout ignores them. */}
        <span className="tag">
          {(item.priority || claim) && (
            <span className="t-chips">
              {item.priority && <PriorityTag />}
              {item.priority && claim && " "}
              {claim && <ClaimTag claim={claim} />}
              {claim?.group && " "}
              {claim?.group && <GroupTag group={claim.group} />}
            </span>
          )}
          {(item.priority || claim) && " "}
          <ProductImage src={item.imageUrl} className="t-photo" />
          <span className="t-title">{item.title}</span>
          {price && " "}
          {price && <span className="t-price">{price}</span>}
          <span className="sr-only">. A gift on {ownerName}&apos;s list</span>
        </span>
      </button>

      <Sheet open={detailOpen} onClose={close} labelledBy={titleId}>
        <GiftDetail
          item={item}
          ownerName={ownerName}
          titleId={titleId}
          cloth={clothClass(cloth)}
          price={price}
          claimSlot={claimSlot}
          onClose={close}
        />
      </Sheet>
    </>
  );
}

function GiftDetail({
  item,
  ownerName,
  titleId,
  cloth,
  price,
  claimSlot,
  onClose,
}: {
  item: GiftDisplay;
  ownerName: string;
  titleId: string;
  cloth: string;
  price: string | null;
  claimSlot: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="relative">
      <div className={cx("sheet-cloth", cloth)} aria-hidden="true" />
      <button
        type="button"
        aria-label="Close"
        data-autofocus
        onClick={onClose}
        className="absolute top-1.5 right-2.5 grid size-11 cursor-pointer place-items-center rounded-full border-0 bg-card text-ink shadow-float"
      >
        <Icon name="close" />
      </button>
      <div className="px-6 pt-3.5 pb-7 max-sm:pb-[calc(30px+env(safe-area-inset-bottom))]">
        <ProductImage
          src={item.imageUrl}
          className="mb-3.5 aspect-[16/10] w-full rounded-md border-[1.5px] border-line"
        />
        {item.priority && <PriorityTag size="lg" className="mb-2" />}
        {item.store && <p className="text-aside text-ink-2">{item.store}</p>}
        <h2 id={titleId} className="mt-1 mb-2 font-display text-detail-title">
          {item.title}
        </h2>
        {price && <p className="font-display text-detail-price text-cobalt">{price}</p>}
        {item.note && (
          <div className="mt-4 rounded-[4px_12px_12px_4px] border-l-4 border-butter bg-bg py-3 pr-3.5 pl-4">
            <p className="text-meta font-bold text-ink-2">From {shortName(ownerName)}</p>
            <p className="text-lead italic">{item.note}</p>
          </div>
        )}
        {claimSlot && (
          <div className="mt-[18px] flex flex-col items-stretch gap-2.5">{claimSlot}</div>
        )}
        {item.url && (
          <ButtonLink href={item.url} external variant="secondary" className="mt-2.5 w-full">
            <Icon name="link" />
            <span>View product</span>
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
