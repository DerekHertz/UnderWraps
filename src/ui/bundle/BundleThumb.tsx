import type { CSSProperties } from "react";
import { clothBackground, type Cloth } from "../cloth/cloth";
import { cx } from "../cx";
import { Icon } from "../icons";
import { ProductImage } from "../ProductImage";
import { Knot } from "./Bundle";
import type { WrapForm } from "./wrap";

/**
 * A wish bundle drawn small and still, beside a row that says in words what it shows (a shopping
 * list's gift): the same cloth mat, knot, flaps and bought cover as a bundle on the pile
 * (bundle.css), sized by thumb.css. Decorative and not a button, so it never unties; the row's
 * text carries its meaning.
 */
export function BundleThumb({
  imageUrl,
  form,
  cloth,
  className,
}: {
  imageUrl: string | null;
  form: WrapForm;
  /** The cloth it's tied in: the claimer's. */
  cloth: Cloth;
  className?: string;
}) {
  const style = { "--cloth-bg": clothBackground(cloth) } as CSSProperties;
  return (
    <span aria-hidden="true" className={cx("wish thumb", className)} data-form={form} style={style}>
      <span className="wrap" data-cloth={`${cloth.pattern}-${cloth.dye}`}>
        <Knot cloth={cloth} />
        <span className={cx("win", form === "bought" && "closed")}>
          <ProductImage
            src={imageUrl}
            className="photo"
            fit="cover"
            fallback={
              <span className="photo none">
                <Icon name="gift" size={22} strokeWidth={1.5} />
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
              <ProductImage src={imageUrl} className="peek" fit="cover" />
            </>
          )}
        </span>
      </span>
    </span>
  );
}
