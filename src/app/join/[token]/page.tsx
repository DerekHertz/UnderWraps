import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { APP_NAME } from "@/config/app";
import { buttonClasses } from "@/ui/Button";

export const metadata: Metadata = { title: `Join a family · ${APP_NAME}` };

/**
 * Invite link landing. A signed-out visitor signs in first and comes back here. Checking the token
 * and joining the family is #5; until then a signed-in visitor sees a placeholder.
 */
export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <Suspense>
        <JoinForRequest params={params} />
      </Suspense>
    </main>
  );
}

async function JoinForRequest({ params }: Pick<PageProps<"/join/[token]">, "params">) {
  const { token } = await params;
  if (!(await getCurrentUser())) {
    redirect(signInRedirectPath(`/join/${encodeURIComponent(token)}`, ""));
  }
  return (
    <>
      <h1 className="text-cobalt">You&apos;re invited</h1>
      <p className="text-lead text-ink-2">Joining a family from an invite link is coming soon.</p>
      <Link href="/" className={buttonClasses("secondary", "sm")}>
        Go home
      </Link>
    </>
  );
}
