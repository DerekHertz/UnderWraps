import Link from "next/link";
import { APP_NAME } from "@/config/app";
import { cx } from "./cx";
import { Garland } from "./season/decor";

export type NavItem = { href: string; label: string; current?: boolean };

/**
 * The top bar: the wordmark (APP_NAME), the main nav and the signed-in person's initial, with the
 * Christmas string lights hanging underneath when festive touches are on.
 */
export function AppHeader({
  nav,
  viewer,
  homeHref = "/",
}: {
  nav: NavItem[];
  viewer: { name: string; initial: string };
  homeHref?: string;
}) {
  return (
    <>
      <header className="relative z-5 flex h-[60px] items-center gap-3 px-4 laptop:h-[72px] laptop:px-12">
        {/* min-h-11 and the padding make a 44px touch target without moving the lettering. */}
        <Link
          href={homeHref}
          className="-mx-1 inline-flex min-h-11 items-center px-1 font-display text-wordmark text-cobalt no-underline"
        >
          {APP_NAME}
        </Link>
        <nav aria-label="Main" className="ml-auto flex gap-1">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 items-center rounded-pill px-3 font-bold no-underline",
                item.current ? "bg-card text-ink shadow-[0_1px_0_var(--color-line)]" : "text-ink-2",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <span
          role="img"
          aria-label={`Signed in as ${viewer.name}`}
          title={`Signed in as ${viewer.name}`}
          className="grid size-9 place-items-center rounded-full bg-cobalt font-display text-lead leading-none text-white"
        >
          {viewer.initial}
        </span>
      </header>
      <Garland />
    </>
  );
}
