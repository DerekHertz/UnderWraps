import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signInRedirectPath } from "@/auth/paths";
import { APP_NAME } from "@/config/app";
import { joinFamily } from "@/family/actions";
import { getJoinDecision } from "@/family/queries";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { Skeleton } from "@/ui/Skeleton";
import { WelcomeLayout } from "@/ui/WelcomeLayout";

export const metadata: Metadata = { title: `Join a family · ${APP_NAME}` };

/**
 * Invite link landing. A signed-out visitor signs in first and comes back here. A working link
 * offers to join its family; a revoked, unknown or malformed one says so without naming any family.
 */
export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <WelcomeLayout>
      <Suspense fallback={<Skeleton className="h-48 w-full" />}>
        <JoinForRequest params={params} />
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
        <h1 className="text-cobalt">This invite link isn&apos;t valid anymore</h1>
        <p className="text-lead text-ink-2">
          It may have been reset. Ask whoever sent it for the new link.
        </p>
        <Link href="/" className={buttonClasses("secondary")}>
          Go home
        </Link>
      </>
    );
  }

  const heading = (
    <h1 className="wrap-anywhere text-cobalt">
      You&apos;re invited to the {decision.family.name} family
    </h1>
  );

  if (decision.status === "in-other-family") {
    return (
      <>
        {heading}
        <p className="text-lead wrap-anywhere text-ink-2">
          You&apos;re already in the {decision.ownFamily.name} family, and for now an account can be
          in one family.
        </p>
        <Link href="/" className={buttonClasses("secondary")}>
          Go to your family
        </Link>
      </>
    );
  }

  return (
    <>
      {heading}
      <p className="text-lead text-ink-2">
        Make your wishlist, peek at everyone else&apos;s, and nobody ends up with two of the same
        thing.
      </p>
      <form action={joinFamily}>
        <input type="hidden" name="token" value={token} />
        <button type="submit" className={cx(buttonClasses("primary"), "w-full")}>
          Join the family
        </button>
      </form>
    </>
  );
}
