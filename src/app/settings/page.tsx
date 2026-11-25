import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { APP_NAME } from "@/config/app";
import { resetInvite } from "@/family/actions";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { CopyInviteLink } from "./CopyInviteLink";

export const metadata: Metadata = { title: `Family settings · ${APP_NAME}` };

export default function SettingsPage() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader />
      </Suspense>
      <main className="mx-auto grid w-full max-w-[640px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6">
        <Link
          href="/"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 justify-self-start font-bold text-ink-2 no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <h1>Family settings</h1>
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <InviteSettings />
        </Suspense>
      </main>
    </>
  );
}

/** The origin people open the link on: this request's host, as the browser (or proxy) sent it. */
async function requestOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

async function InviteSettings() {
  const family = await getMyFamily();
  if (!family) redirect("/");
  const { token } = await getInviteSettings(family.id);
  return (
    <Card className="grid gap-4 p-[18px] laptop:p-6">
      <div>
        <h2 className="font-display text-section">Invite link</h2>
        <p className="mt-1 text-ink-2">
          Anyone with this link can join the {family.name} family. Share it in the family chat.
        </p>
      </div>
      {token ? (
        <CopyInviteLink url={`${await requestOrigin()}/join/${token}`} />
      ) : (
        <p className="text-ink-2">There&apos;s no working invite link right now.</p>
      )}
      <form action={resetInvite} className="grid gap-2 border-t-2 border-line pt-4">
        <input type="hidden" name="familyId" value={family.id} />
        <p className="text-label text-ink-2">
          {token
            ? "Shared it somewhere it shouldn't be? Resetting turns the old link off right away."
            : "Make a new link to invite people."}
        </p>
        <button
          type="submit"
          className={cx(buttonClasses("secondary", "sm"), "justify-self-start")}
        >
          {token ? "Reset link" : "Make a new link"}
        </button>
      </form>
    </Card>
  );
}
