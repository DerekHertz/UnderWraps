import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "md" | "sm";

const BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-pill border-2 font-body font-bold leading-none no-underline cursor-pointer transition-colors duration-150";

const VARIANTS: Record<ButtonVariant, string> = {
  // A solid cobalt pill on a 3px shelf. Disabled drops the shelf and goes flat grey (5.3:1).
  primary:
    "border-transparent bg-cobalt text-white shadow-button-primary hover:bg-cobalt-deep disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-ink disabled:shadow-none",
  secondary: "bg-card text-ink border-ink hover:bg-bg",
  ghost: "border-transparent bg-transparent text-ink hover:bg-ink/6",
};

const SIZES: Record<ButtonSize, string> = {
  md: "min-h-12 px-[22px] text-body",
  sm: "min-h-11 px-3 text-label",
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
