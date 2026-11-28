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
  className,
  children,
}: {
  /** Whose page this is; the night sky when absent. */
  cloth?: Cloth;
  back?: { href: string; label: string };
  className?: string;
  children?: ReactNode;
}) {
  const style = cloth ? washStyle(cloth) : undefined;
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
        {back && (
          <Link href={back.href} className="band-back">
            <Icon name="back" size={20} strokeWidth={1.7} />
            <span>{back.label}</span>
          </Link>
        )}
        {children}
      </div>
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
