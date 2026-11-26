import type { ReactNode } from "react";
import type { ClaimMark } from "./claim";
import { cx } from "./cx";
import { shortName } from "./gift";
import { Icon } from "./icons";

/**
 * A claim chip: words, an icon and a filled pill, so it reads at a glance without relying on colour.
 * "Claimed by you" (green, check) or "{Name} is getting it" (lilac, gift).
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
        "claim-tag inline-flex items-center gap-1 rounded-pill font-bold",
        size === "sm" ? "py-[3px] pr-[9px] pl-1.5 text-meta" : "py-1.5 pr-3 pl-[9px] text-label",
        mine ? "bg-me-bg text-me-ink" : "bg-other-bg text-other-ink",
        className,
      )}
      data-claim={claim.status}
    >
      <Icon name={mine ? "check" : "gift"} size={size === "sm" ? 15 : 18} />
      {children ?? (mine ? "Claimed by you" : `${shortName(claim.claimerName)} is getting it`)}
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
        "priority-tag inline-flex items-center gap-1 rounded-pill bg-new-bg font-bold text-new-ink",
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
    <span className="rounded-pill bg-new-bg px-[7px] text-meta font-bold text-new-ink">
      {count} new
    </span>
  );
}
