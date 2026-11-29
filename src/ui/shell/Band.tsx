import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { DYES, clothBackground, headerWash, type Cloth } from "../cloth/cloth";
import { cx } from "../cx";
import { Icon } from "../icons";

/**
 * The cloth header band at the top of a page (DESIGN.md "Cloth header"): the night sky (with the
 * winter layer's snow) on the family home and the welcome screens, or a person's cloth, its pattern
 * at 3x under a wash of their dye. It leaves room at the top for the brand bar (AppBar) and holds
 * the back link and the page's one display title in white.
 */
export function Band({
  cloth,
  back,
  action,
  className,
  children,
}: {
  /** Whose page this is; the night sky when absent. */
  cloth?: Cloth;
  /** The back link, or (in a loading skeleton) a placeholder of its size. */
  back?: { href: string; label: string } | ReactNode;
  /**
   * A control across from the back link, at most its 44px tall (the creator's Remove from family).
   * It sits in the back link's row, so the title below is where it would be without it.
   */
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const style = cloth ? washStyle(cloth) : undefined;
  const backLink =
    back && typeof back === "object" && "href" in back ? (
      <Link href={back.href} className="band-back">
        <Icon name="back" size={20} strokeWidth={1.7} />
        <span>{back.label}</span>
      </Link>
    ) : (
      back
    );
  return (
    <div className={cx("band", cloth ? "band-cloth" : "band-sky", className)} style={style}>
      {cloth ? (
        <div
          aria-hidden="true"
          className="weave"
          style={{ background: clothBackground(cloth) }}
          data-cloth={`${cloth.pattern}-${cloth.dye}`}
        />
      ) : (
        <div aria-hidden="true" className="snow xmas" />
      )}
      <div className="band-in">
        {action ? (
          <div className="band-top">
            {backLink}
            {action}
          </div>
        ) : (
          backLink
        )}
        {children}
      </div>
    </div>
  );
}

/**
 * A strip of a person's cloth with the band's wash, for the head of a panel about them (a shopping
 * list's "For Ann"). White text on it clears 4.5:1 on every dye, as in the band.
 */
export function ClothStrip({
  cloth,
  className,
  children,
}: {
  cloth: Cloth;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx("band band-cloth", className)} style={washStyle(cloth)}>
      <div
        aria-hidden="true"
        className="weave"
        style={{ background: clothBackground(cloth) }}
        data-cloth={`${cloth.pattern}-${cloth.dye}`}
      />
      {children}
    </div>
  );
}

function washStyle(cloth: Cloth): CSSProperties {
  const wash = headerWash(cloth.dye);
  return {
    "--dye": DYES[cloth.dye].bg,
    "--wash-top": `${wash.top}%`,
    "--wash-mid": `${wash.mid}%`,
    "--wash-bottom": `${wash.bottom}%`,
  } as CSSProperties;
}

/**
 * Just the bar's strip of night sky, ending in the snow sheet's curved edge: for pages whose title
 * still sits in their own content (the list screens until #71).
 */
export function SlimBand() {
  return (
    <div aria-hidden="true" className="band band-sky band-slim">
      <div className="band-in" />
    </div>
  );
}

/** The snow sheet: the page's ground, overlapping the band by 28px with 26px top corners. */
export function SnowSheet({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="snow-sheet">
      <div className={cx("snow-sheet-in", className)}>{children}</div>
    </div>
  );
}
