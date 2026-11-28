import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { BrandLockup, WELCOME_LEAD, WELCOME_TITLE, WelcomeLayout } from "@/ui/WelcomeLayout";

export const metadata: Metadata = { title: "Page not found" };

/**
 * The app's 404: unknown addresses, member pages you may not see (the proxy rewrites those here
 * with a 404 before rendering starts) and notFound() from a stale page or action. It renders for
 * anyone, signed in or not, so it reads nothing from the request and says nothing about why.
 */
export default function NotFound() {
  return (
    <WelcomeLayout>
      <BrandLockup />
      <h1 className={WELCOME_TITLE}>Nothing to unwrap here</h1>
      <p className={WELCOME_LEAD}>
        This page isn&apos;t here, or it isn&apos;t yours to open. The link may be old, or the
        family may have changed since.
      </p>
      <Link href="/" className={cx(buttonClasses("on-cloth"), "mt-[22px]")}>
        Back to your family
      </Link>
    </WelcomeLayout>
  );
}
