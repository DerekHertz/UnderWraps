"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Cloth } from "../cloth/cloth";
import { formatPrice } from "../gift";
import { Icon } from "../icons";
import { OPEN_AFTER_MS, prefersReducedMotion } from "../motion";
import { closeGift, finishUntie, openGift, useOpenStage } from "../openGift";
import { ProductImage } from "../ProductImage";
import { Sheet } from "../Sheet";
import { Bundle, TopWish, type BundleState } from "./Bundle";
import { firstName } from "@/lists/labels";
import { bundleLabel, type BundleWish, type GiverWrap } from "./wrap";

/** Everything the opened wish shows: the bundle's own fields plus where it's from and the note. */
export type GiverWish = BundleWish & { url: string | null; store?: string; note: string | null };

/**
 * A wish on someone else's pile, wrapped as the giver may see it. A tap unties it (the knot lifts,
 * the flaps fold away) and opens the wish: a bottom sheet on a phone, a 460px panel on desktop,
 * holding `actions` (claim, chip in, bought). One wish is open at a time (../openGift). Under reduced
 * motion the bundle stays tied and the panel simply appears.
 */
export function GiverBundle({
  wish,
  wrap,
  ownerCloth,
  ownerName,
  actions,
}: {
  wish: GiverWish;
  wrap: GiverWrap;
  /** The list owner's cloth: an open wish's, and the pile's. */
  ownerCloth: Cloth;
  ownerName: string;
  actions: ReactNode;
}) {
  const key = useId();
  const stage = useOpenStage(key);
  const state: BundleState = stage === "untying" || stage === "untied" ? stage : "tied";
  const opened = stage === "untied" || stage === "revealed";
  const buttonRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const titleId = `${key}title`;
  const cloth = wrap.form === "open" ? ownerCloth : wrap.cloth;
  const chip = wrap.form === "open" ? null : { text: wrap.chip, mine: wrap.mine };

  useEffect(() => {
    if (stage !== "untying") return;
    const timer = window.setTimeout(() => finishUntie(key), OPEN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [stage, key]);

  useEffect(() => () => closeGift(key), [key]);

  // Runs after the Sheet's own effect has closed the <dialog>; while it is modal the pile is inert.
  // A wish that left the pile's filter while it was open (claimed under Open, say) is hidden now,
  // so focus goes to the filter's chosen option instead (bundle.css).
  useEffect(() => {
    if (opened || !returnFocus.current) return;
    returnFocus.current = false;
    const button = buttonRef.current;
    if (!button) return;
    button.focus();
    if (document.activeElement !== button) focusFilter(button);
  }, [opened]);

  // A claim's answer can arrive after its sheet was closed and focus came back here. If it moves the
  // wish out of the filter, the bundle hides with focus on it, and the browser would drop focus to
  // the page. Before it does (this runs in the same commit), hand focus to the filter. Focus the
  // user has moved anywhere else stays put.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (!button || document.activeElement !== button || button.checkVisibility()) return;
    focusFilter(button);
  }, [wrap.form]);

  function open() {
    if (stage) return;
    openGift(key, prefersReducedMotion() ? "revealed" : "untying");
  }

  function close() {
    returnFocus.current = true;
    closeGift(key);
  }

  return (
    <Bundle
      wish={wish}
      form={wrap.form}
      cloth={cloth}
      pileCloth={ownerCloth}
      chip={chip}
      label={bundleLabel(wish, chip?.text ?? "Open", "Untie to see details")}
      state={state}
      buttonRef={buttonRef}
      onClick={open}
    >
      <Sheet open={opened} onClose={close} labelledBy={titleId} variant="panel">
        <OpenedWish
          wish={wish}
          ownerName={ownerName}
          titleId={titleId}
          actions={actions}
          onClose={close}
        />
      </Sheet>
    </Bundle>
  );
}

/** The filter's chosen option (PileFilter), for when this bundle is hidden (bundle.css). */
function focusFilter(button: HTMLElement) {
  button.closest("[data-show]")?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
}

/** The opened wish (mockups/under-wraps-r2 giver.html `.opened`), in the bundle's own cloth. */
function OpenedWish({
  wish,
  ownerName,
  titleId,
  actions,
  onClose,
}: {
  wish: GiverWish;
  ownerName: string;
  titleId: string;
  actions: ReactNode;
  onClose: () => void;
}) {
  const first = firstName(ownerName);
  return (
    <div className="opened">
      <button
        type="button"
        className="opened-x"
        aria-label="Close"
        data-autofocus
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
      <div className="opened-edge">
        <div className="weave" aria-hidden="true" />
        <ProductImage
          src={wish.imageUrl}
          className="opened-photo"
          fit="cover"
          fallback={<div className="opened-photo-none" aria-hidden="true" />}
        />
      </div>
      <div className="opened-body">
        <h2 id={titleId}>{wish.title}</h2>
        <div className="priceline">
          {wish.priceCents !== null && <b className="num">{formatPrice(wish.priceCents)}</b>}
          {wish.priority && <TopWish>{`${first}’s top wish`}</TopWish>}
          {wish.url && wish.store && (
            <a className="store" href={wish.url} target="_blank" rel="noopener noreferrer">
              {wish.store}
              <Icon name="link" size={15} />
            </a>
          )}
        </div>
        {wish.note && (
          <blockquote className="note">
            <cite>{first} says</cite>
            {wish.note}
          </blockquote>
        )}
        <div className="actions">{actions}</div>
        <p className="fine">
          <Icon name="lock" size={16} />
          Only givers see this. {first} sees the wish, nothing more.
        </p>
      </div>
    </div>
  );
}
