import { useId, type CSSProperties, type ReactNode, type Ref } from "react";
import { clothBackground, clothTile, type Cloth } from "../cloth/cloth";
import { cx } from "../cx";
import { formatPrice } from "../gift";
import { Icon } from "../icons";
import { ProductImage } from "../ProductImage";
import { StateChip } from "../StateChip";
import type { BundleWish, WrapForm } from "./wrap";

// The wish bundle (DESIGN.md "The wish bundle", mockups/under-wraps-r2 `wish()` in build.mjs): a
// cloth mat around a square photo window, a knot on its top edge, the title and price below on the
// page ground. The form says how tightly it's tied; src/ui/bundle/bundle.css draws each one and the
// untie. OwnerBundle and GiverBundle drive it; neither page renders this directly.

/** tied: on the pile. untying: the untie is playing. untied: laid open behind its opened wish. */
export type BundleState = "tied" | "untying" | "untied";

/** The knot and its two ears, in one cloth, from the shapes <BundleSprite> defines once. */
export function Knot({ cloth }: { cloth: Cloth }) {
  const id = useId().replace(/[^\w-]/g, "");
  const tile = clothTile(cloth);
  const html =
    `<pattern id="${id}" width="${tile.w}" height="${tile.h}" patternUnits="userSpaceOnUse">${tile.body}</pattern>` +
    `<use href="#uw-knot" fill="url(#${id})"/>` +
    `<use class="xmas" href="#uw-sprig" transform="translate(-3.8 3.8) rotate(-14 21 12.4) scale(.95)"/>`;
  return (
    <svg
      className="knot"
      viewBox="0 0 80 44"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * One bundle on the pile, as a list item: the tied button, then its title and price. `form` and
 * `chip` come only from a GiverWrap; the owner's bundles are always "open" with no chip, the same
 * markup whatever has happened to the wish.
 */
export function Bundle({
  wish,
  form,
  cloth,
  chip,
  label,
  state,
  buttonRef,
  onClick,
  pileCloth,
  children,
}: {
  wish: BundleWish;
  form: WrapForm;
  /** The cloth it's tied in. */
  cloth: Cloth;
  chip: { text: string; mine: boolean } | null;
  label: string;
  state: BundleState;
  buttonRef?: Ref<HTMLButtonElement>;
  onClick: () => void;
  /** The pile's own cloth (its --cloth-bg): a bundle in it paints nothing of its own. */
  pileCloth: Cloth;
  /** What opens from it (its Sheet), kept inside the item. */
  children?: ReactNode;
}) {
  const own = cloth.pattern !== pileCloth.pattern || cloth.dye !== pileCloth.dye;
  const style = own ? ({ "--cloth-bg": clothBackground(cloth) } as CSSProperties) : undefined;
  return (
    <li className="wish" data-wish="" data-form={form} data-state={state} style={style}>
      <button
        ref={buttonRef}
        type="button"
        className="wrap"
        aria-label={label}
        aria-haspopup="dialog"
        onClick={onClick}
        data-cloth={`${cloth.pattern}-${cloth.dye}`}
      >
        <Knot cloth={cloth} />
        <span className={cx("win", form === "bought" && "closed")}>
          <ProductImage
            src={wish.imageUrl}
            className="photo"
            fit="cover"
            fallback={
              <span className="photo none">
                <Icon name="gift" size={34} strokeWidth={1.5} />
              </span>
            }
          />
          {(form === "chip-in" || form === "claimed") && (
            <span className="flaps">
              <i className="flap l" />
              <i className="flap r" />
            </span>
          )}
          {form === "bought" && (
            <>
              <span className="cover" />
              <ProductImage src={wish.imageUrl} className="peek" fit="cover" />
            </>
          )}
        </span>
        {chip && (
          <StateChip mine={chip.mine} bought={form === "bought"} className="lab" data-chip="">
            {chip.text}
          </StateChip>
        )}
      </button>
      <h2 className="wt">{wish.title}</h2>
      <p className="meta">
        {wish.priceCents !== null && (
          <span className="price num">{formatPrice(wish.priceCents)}</span>
        )}
        {wish.priority && <TopWish />}
      </p>
      {children}
    </li>
  );
}

export function TopWish({ children = "Top wish" }: { children?: string }) {
  return (
    <span className="topwish">
      <Icon name="star" size={13} className={cx("fill-current stroke-0")} />
      {children}
    </span>
  );
}
