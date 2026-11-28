import type { ReactNode } from "react";
import { groupLabel, type ClaimGroup, type ClaimMark } from "./claim";
import { cx } from "./cx";
import { shortName } from "./gift";
import { Icon } from "./icons";

/**
 * A claim chip: words, an icon and a filled pill, so it reads at a glance without relying on colour.
 * Yours (green, check: "Claimed by you", "Bought by you") or someone else's (lilac, gift: "{Name} is
 * getting it", "{Name} bought it").
 */
export function ClaimTag({
  claim,
  size = "sm",
  children,
  className,
}: {
  claim: ClaimMark;
  size?: "sm" | "lg";
  /** Override the default words, e.g. "Ruth is getting this" in the detail. */
  children?: ReactNode;
  className?: string;
}) {
  const mine = claim.status === "mine";
  return (
    <span
      className={cx(
        "claim-tag inline-flex items-center gap-1 rounded-control font-bold",
        size === "sm" ? "py-[3px] pr-[9px] pl-1.5 text-meta" : "py-1.5 pr-3 pl-[9px] text-label",
        mine ? "bg-primary text-on-primary" : "bg-sunk text-ink",
        className,
      )}
      data-claim={claim.status}
    >
      <Icon name={mine ? "check" : "gift"} size={size === "sm" ? 15 : 18} />
      {children ?? claimWords(claim)}
    </span>
  );
}

/** "Claimed by you", "Bought by you", "Ruth is getting it", "Ruth bought it". */
export function claimWords(claim: ClaimMark): string {
  if (claim.status === "mine") return claim.bought ? "Bought by you" : "Claimed by you";
  const name = shortName(claim.claimerName);
  return claim.bought ? `${name} bought it` : `${name} is getting it`;
}

/** "Group gift · 3 in": a group gift (#52), for anyone but the list's owner. */
export function GroupTag({
  group,
  size = "sm",
  className,
}: {
  group: ClaimGroup;
  size?: "sm" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cx(
        "group-tag inline-flex items-center gap-1 rounded-control bg-sunk font-bold text-ink",
        size === "sm" ? "py-[3px] pr-[9px] pl-1.5 text-meta" : "py-1.5 pr-3 pl-[9px] text-label",
        className,
      )}
    >
      <Icon name="people" size={size === "sm" ? 15 : 18} />
      {groupLabel(group)}
    </span>
  );
}

/**
 * "Top wish": the owner flagged it as one they want most. Words plus a star, never colour alone.
 * Everyone sees it, the owner too: it is the owner's own word, not claim data.
 */
export function PriorityTag({
  size = "sm",
  className,
}: {
  size?: "sm" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cx(
        "priority-tag inline-flex items-center gap-1 rounded-control bg-berry-wash font-bold text-berry",
        size === "sm" ? "py-[3px] pr-[9px] pl-1.5 text-meta" : "py-1.5 pr-3 pl-[9px] text-label",
        className,
      )}
    >
      <Icon name="star" size={size === "sm" ? 15 : 18} />
      Top wish
    </span>
  );
}

/** "2 new": wishes added since your last visit. */
export function NewBadge({ count }: { count: number }) {
  return (
    <span className="rounded-control bg-berry-wash px-[7px] text-meta font-bold text-berry">
      {count} new
    </span>
  );
}
