import Link from "next/link";
import { ACCOUNT_PATH } from "@/account/paths";
import { BrandMark } from "@/brand/BrandMark";
import { APP_NAME } from "@/config/app";
import { buttonClasses } from "./Button";
import { cx } from "./cx";
import { Icon } from "./icons";
import { Garland } from "./season/decor";

export type NavItem = { href: string; label: string; current?: boolean };

/**
 * The top bar: the logo (the furoshiki mark and APP_NAME), the main nav, the signed-in person's initial linking to
 * their account and (given a `signOut` server action) a Sign out button, with the Christmas string
 * lights hanging underneath when festive touches are on. Under 640px the account link is just the
 * initial, Sign out is an icon and the gaps tighten, and under 480px the name is read out but only
 * the mark shows, so the bar holds one line down to 375px.
 */
export function AppHeader({
  nav,
  viewer,
  homeHref = "/",
  accountCurrent = false,
  signOut,
}: {
  nav: NavItem[];
  viewer: { name: string; initial: string };
  homeHref?: string;
  /** The account page is the one on screen. */
  accountCurrent?: boolean;
  signOut?: () => Promise<void>;
}) {
  return (
    <>
      <header className="relative z-5 flex h-[60px] items-center gap-1 px-4 sm:gap-3 laptop:h-[72px] laptop:px-12">
        {/* min-h-11 and the padding make a 44px touch target without moving the lettering. */}
        <Link
          href={homeHref}
          className="-mx-1 inline-flex min-h-11 min-w-11 shrink-0 items-center gap-2 px-1 font-display text-wordmark text-cobalt no-underline"
        >
          <BrandMark className="size-9 laptop:size-10" />
          <span className="max-[479px]:sr-only">{APP_NAME}</span>
        </Link>
        <nav aria-label="Main" className="ml-auto flex gap-1">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={cx(
                "inline-flex min-h-11 items-center rounded-pill px-2 font-bold no-underline sm:px-3",
                item.current ? "bg-card text-ink shadow-[0_1px_0_var(--color-line)]" : "text-ink-2",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {/* Named by its own text, "Account" (visually hidden on phones), so the initial is decoration
            and who is signed in is the link's description. */}
        <Link
          href={ACCOUNT_PATH}
          title={`Signed in as ${viewer.name}`}
          aria-current={accountCurrent ? "page" : undefined}
          className={cx(
            "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-pill font-bold no-underline max-sm:min-w-11 max-sm:justify-center sm:pr-3 sm:pl-1",
            accountCurrent ? "bg-card text-ink shadow-[0_1px_0_var(--color-line)]" : "text-ink-2",
          )}
        >
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-full bg-cobalt font-display text-lead leading-none text-white"
          >
            {viewer.initial}
          </span>
          <span className="max-sm:sr-only">Account</span>
        </Link>
        {signOut && (
          <form action={signOut}>
            <button
              type="submit"
              title="Sign out"
              className={cx(buttonClasses("ghost", "sm"), "max-sm:w-11 max-sm:px-0")}
            >
              <Icon name="signOut" className="sm:hidden" />
              <span className="max-sm:sr-only">Sign out</span>
            </button>
          </form>
        )}
      </header>
      <Garland />
    </>
  );
}
