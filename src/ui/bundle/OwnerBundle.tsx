"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { Cloth } from "../cloth/cloth";
import { OPEN_AFTER_MS, prefersReducedMotion } from "../motion";
import { Bundle, type BundleState } from "./Bundle";
import { bundleLabel, type BundleWish } from "./wrap";

/**
 * A wish as its owner sees it: exactly the bundle's own fields. Any claim-shaped key is a type
 * error, so a page can't hand an owner's bundle a giver's wish by mistake.
 */
export type OwnerWish = BundleWish & {
  claim?: never;
  wrap?: never;
  bought?: never;
  group?: never;
};

/**
 * A wish on its owner's own pile (DESIGN.md: "The owner view uses the Open form for every wish,
 * always"): open, in the owner's cloth, no chip, no flap, and the same untie for every wish. Its props
 * have nowhere to put claim data. A tap unties it and `onOpen` opens the wish to edit; `opened` keeps
 * it untied while that's showing. Under reduced motion it opens straight away.
 */
export function OwnerBundle({
  wish,
  cloth,
  opened,
  onOpen,
}: {
  wish: OwnerWish;
  cloth: Cloth;
  opened: boolean;
  onOpen: () => void;
}) {
  const [untying, setUntying] = useState(false);
  const opening = useEffectEvent(() => {
    setUntying(false);
    onOpen();
  });

  useEffect(() => {
    if (!untying) return;
    const timer = window.setTimeout(opening, OPEN_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [untying]);

  function open() {
    if (untying || opened) return;
    if (prefersReducedMotion()) onOpen();
    else setUntying(true);
  }

  const state: BundleState = untying ? "untying" : opened ? "untied" : "tied";
  // Only the wish's own fields reach the markup.
  const own: BundleWish = {
    id: wish.id,
    title: wish.title,
    priceCents: wish.priceCents,
    imageUrl: wish.imageUrl,
    priority: wish.priority,
  };
  return (
    <Bundle
      wish={own}
      form="open"
      cloth={cloth}
      pileCloth={cloth}
      chip={null}
      label={bundleLabel(own, null, "Open to edit")}
      state={state}
      onClick={open}
    />
  );
}
