import type { Claim } from "../claim";
import type { Cloth } from "../cloth/cloth";
import { firstName } from "@/lists/labels";
import { formatPrice } from "../gift";

/**
 * How a wish is wrapped on a giver's pile (DESIGN.md "The wish bundle"): how tightly it's tied says
 * how spoken-for it is, and whose cloth it wears says who has it. Every form but open carries a text
 * chip, so the meaning never rests on the wrap's shape or colour alone.
 *
 * The owner's own pile never gets a Wrap: OwnerBundle has no prop that could hold one.
 */
export type WrapForm = "open" | "chip-in" | "claimed" | "bought";

export type GiverWrap =
  | { form: "open" }
  | {
      form: Exclude<WrapForm, "open">;
      /** The claimer's cloth: the organizer's, for a group gift. */
      cloth: Cloth;
      /** The state chip's words: "Marcus has it", "You + 2 chipping in", "Priya · bought". */
      chip: string;
      /** Yours, or a group gift you're in: the dark chip. */
      mine: boolean;
    };

export const OPEN_WRAP: GiverWrap = { form: "open" };

/** The wrap a giver sees on a wish with `claim`, tied in `claimerCloth`. */
export function giverWrap(claim: Claim, claimerCloth: Cloth): GiverWrap {
  if (claim.status === "open") return OPEN_WRAP;
  const byMe = claim.status === "mine";
  const group = claim.group;
  const imIn = byMe || Boolean(group?.imIn);
  const who = byMe ? null : firstName(claim.claimerName);
  const others = (group?.count ?? 1) - 1;
  if (claim.bought) {
    const chip = byMe ? "Yours · bought" : imIn ? `You + ${others} · bought` : `${who} · bought`;
    return { form: "bought", cloth: claimerCloth, chip, mine: imIn };
  }
  if (group) {
    const chip = imIn
      ? others > 0
        ? `You + ${others} chipping in`
        : "Yours · open to chip in"
      : others > 0
        ? `${who} + ${others} chipping in`
        : `${who} · open to chip in`;
    return { form: "chip-in", cloth: claimerCloth, chip, mine: imIn };
  }
  return {
    form: "claimed",
    cloth: claimerCloth,
    chip: byMe ? "Yours" : `${who} has it`,
    mine: byMe,
  };
}

/** What a bundle shows of its wish, the owner's and a giver's alike. */
export type BundleWish = {
  id: string;
  title: string;
  /** Whole cents, or null when the wish has no price. */
  priceCents: number | null;
  imageUrl: string | null;
  priority: boolean;
};

/**
 * A bundle's accessible name: what the wish is, then (for a giver) its chip, then what a tap does.
 * "Hario V60 kit, $34. Top wish. Marcus has it. Untie to see details."
 */
export function bundleLabel(wish: BundleWish, chip: string | null, verb: string): string {
  const price = wish.priceCents === null ? "" : `, ${formatPrice(wish.priceCents)}`;
  const top = wish.priority ? " Top wish." : "";
  const state = chip === null ? "" : ` ${chip}.`;
  return `${wish.title}${price}.${top}${state} ${verb}.`;
}
