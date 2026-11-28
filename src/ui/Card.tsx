import type { HTMLAttributes } from "react";
import { cx } from "./cx";
import { clothClass, type Cloth } from "./gift";

/**
 * A panel (DESIGN.md "Panels"): white, 18px corners, nearly flat on the snow. Never nested. With
 * `cloth`, a strip of that cloth runs down the left edge (the owner's list editor, until #71).
 */
export function Card({
  cloth,
  className,
  children,
  ...rest
}: { cloth?: Cloth } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "overflow-hidden rounded-panel bg-surface shadow-panel",
        cloth && "grid grid-cols-[10px_minmax(0,1fr)]",
        className,
      )}
      {...rest}
    >
      {cloth ? (
        <>
          <span aria-hidden="true" className={cx(clothClass(cloth), "[background:var(--cloth)]")} />
          <div className="min-w-0">{children}</div>
        </>
      ) : (
        children
      )}
    </div>
  );
}

/** Card under its design-system name. */
export const Panel = Card;
