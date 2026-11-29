import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { cx } from "./cx";

/**
 * primary: night ink, one per view. quiet: a 1.5px line, fills with sunk on hover. on-cloth: white
 * on a cloth header or the night sky. quiet-on-cloth: a white 1.5px line and white text on a cloth,
 * for an action that shouldn't be the loudest thing there (Remove from family). plain: no border,
 * for icon actions and dismissals; plain-on-cloth is the same in white on a cloth.
 */
export type ButtonVariant =
  "primary" | "quiet" | "on-cloth" | "quiet-on-cloth" | "plain" | "plain-on-cloth";
export type ButtonSize = "md" | "sm";

// 11px corners, never a pill (DESIGN.md "Buttons"). A press scales to 0.98.
const BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-control border-[1.5px] font-body font-semibold leading-none no-underline cursor-pointer transition-[background-color,transform] duration-150 ease-out active:scale-[.98] disabled:cursor-not-allowed disabled:active:scale-100";

const VARIANTS: Record<ButtonVariant, string> = {
  // Hover warms 14% toward berry. Disabled goes flat: sunk with soft ink.
  primary:
    "border-primary bg-primary text-on-primary hover:bg-[color-mix(in_srgb,var(--color-primary)_86%,var(--color-berry))] disabled:border-sunk disabled:bg-sunk disabled:text-ink-soft",
  quiet:
    "border-line bg-transparent text-ink hover:bg-sunk disabled:text-ink-soft disabled:hover:bg-transparent",
  "on-cloth": "border-white bg-white text-night-ink hover:bg-snow disabled:opacity-70",
  // On a cloth, hover darkens: a white wash would drop white under 4.5:1 on the lightest dyes
  // (DESIGN.md "Navigation").
  "quiet-on-cloth":
    "border-white bg-transparent text-white hover:bg-cloth-shade disabled:opacity-70 disabled:hover:bg-transparent",
  plain: "border-transparent bg-transparent text-ink hover:bg-sunk disabled:text-ink-soft",
  "plain-on-cloth": "border-transparent bg-transparent text-white hover:bg-cloth-shade",
};

const SIZES: Record<ButtonSize, string> = {
  md: "min-h-[46px] px-[18px] text-label",
  sm: "min-h-11 px-3.5 text-label",
};

export function buttonClasses(variant: ButtonVariant = "primary", size: ButtonSize = "md") {
  return cx(BASE, VARIANTS[variant], SIZES[size]);
}

type Common = { variant?: ButtonVariant; size?: ButtonSize };

export function Button({
  variant,
  size,
  className,
  type = "button",
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={cx(buttonClasses(variant, size), className)} {...rest} />;
}

/** A link styled as a button. External links open in a new tab without leaking the opener. */
export function ButtonLink({
  variant,
  size,
  className,
  external = false,
  ...rest
}: Common & { href: string; external?: boolean } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      className={cx(buttonClasses(variant, size), className)}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      {...rest}
    />
  );
}
