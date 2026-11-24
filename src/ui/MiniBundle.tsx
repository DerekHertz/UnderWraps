import { cx } from "./cx";
import { clothClass, clothFor, initialOf } from "./gift";

/**
 * The family avatar: a small cloth pouch with two knot ears and an initial sticker. The cloth is
 * picked from the person's id, so everyone keeps theirs. Decorative: the name is always written
 * next to it.
 */
export function MiniBundle({
  personId,
  name,
  size = "sm",
  showInitial = true,
  className,
}: {
  personId: string;
  name: string;
  size?: "sm" | "lg";
  showInitial?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx("mini", clothClass(clothFor(`${personId}x`)), className)}
      data-size={size}
      aria-hidden="true"
    >
      <span className="mini-nub" />
      {showInitial && <span className="mini-sticker">{initialOf(name)}</span>}
    </span>
  );
}
