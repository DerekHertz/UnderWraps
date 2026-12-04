"use client";

import type { Cloth } from "../cloth/cloth";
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
 * A wish on its owner's own pile (Original design: "The owner view uses the Open form for every wish,
 * always"): open, in the owner's cloth, no chip, no flap, and the same untie for every wish. Its props
 * have nowhere to put claim data. The editor owns `state` and the untie's timer (MyListEditor), so
 * opening anything else cancels an untie that hasn't finished; a tap here only calls `onOpen`.
 */
export function OwnerBundle({
  wish,
  cloth,
  state,
  onOpen,
}: {
  wish: OwnerWish;
  cloth: Cloth;
  state: BundleState;
  onOpen: () => void;
}) {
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
      onClick={onOpen}
    />
  );
}
