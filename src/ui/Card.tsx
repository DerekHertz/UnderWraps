import type { HTMLAttributes } from "react";
import { cx } from "./cx";
import { clothClass, type Cloth } from "./gift";

/**
 * A paper card. With `cloth`, a 10px strip of that cloth runs down the left edge: the owner's own
 * wishes are plain cards like this, never wrapped (you know what's in them).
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
        "overflow-hidden rounded-lg bg-card shadow-card",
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
