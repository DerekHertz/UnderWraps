import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signInRedirectPath } from "@/auth/paths";
import { joinFamily } from "@/family/actions";
import { getJoinDecision } from "@/family/queries";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { LoadingStatus } from "@/ui/Skeleton";
import { BrandLockup, WELCOME_LEAD, WELCOME_TITLE, WelcomeLayout } from "@/ui/WelcomeLayout";
import { ViewerSessionKey } from "../../ViewerSessionKey";

export const metadata: Metadata = { title: "Join a family" };

/**
 * Invite link landing. A signed-out visitor signs in first and comes back here. A working link
 * offers to join its family; a revoked, unknown or malformed one says so without naming any family.
 */
export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <WelcomeLayout>
      <BrandLockup />
      <Suspense
        fallback={
          <LoadingStatus label="Loading the invite" className="mt-[26px] w-full max-w-[460px]">
            <span
              aria-hidden="true"
              className="block h-48 w-full rounded-panel bg-white/15 motion-safe:animate-pulse"
            />
          </LoadingStatus>
        }
      >
        <JoinForRequest params={params} />
        {/* A sign-in from an invite comes back here: another tab drops the last viewer's pages. */}
        <ViewerSessionKey />
      </Suspense>
    </WelcomeLayout>
  );
}

async function JoinForRequest({ params }: Pick<PageProps<"/join/[token]">, "params">) {
  const { token } = await params;
  const decision = await getJoinDecision(token);
  if (!decision) redirect(signInRedirectPath(`/join/${encodeURIComponent(token)}`, ""));
  if (decision.status === "member") redirect("/");

  if (decision.status === "invalid") {
    return (
      <>
        <h1 className={WELCOME_TITLE}>This invite link isn&apos;t valid anymore</h1>
        <p className={WELCOME_LEAD}>
          It may have been reset. Ask whoever sent it for the new link.
        </p>
        <Link href="/" className={cx(buttonClasses("on-cloth"), "mt-[22px]")}>
          Go home
        </Link>
      </>
    );
  }

  const heading = (
    <h1 className={cx(WELCOME_TITLE, "wrap-anywhere")}>
      You&apos;re invited to the {decision.family.name} family
    </h1>
  );

  if (decision.status === "in-other-family") {
    return (
      <>
        {heading}
        <p className={cx(WELCOME_LEAD, "wrap-anywhere")}>
          You&apos;re already in the {decision.ownFamily.name} family, and for now an account can be
          in one family.
        </p>
        <Link href="/" className={cx(buttonClasses("on-cloth"), "mt-[22px]")}>
          Go to your family
        </Link>
      </>
    );
  }

  return (
    <>
      {heading}
      <p className={WELCOME_LEAD}>
        Make your wishlist, peek at everyone else&apos;s, and nobody ends up with two of the same
        thing.
      </p>
      <form action={joinFamily} className="mt-[22px] max-w-[340px]">
        <input type="hidden" name="token" value={token} />
        <button
          type="submit"
          className={cx(buttonClasses("on-cloth"), "min-h-[52px] w-full text-[16.5px]")}
        >
          Join the family
        </button>
      </form>
    </>
  );
}
