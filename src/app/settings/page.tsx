import type { Metadata } from "next";
import { requestOrigin } from "@/config/origin";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { resetInvite } from "@/family/actions";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { PanelLoading } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { SlimBand } from "@/ui/shell/Band";
import { CopyInviteLink } from "./CopyInviteLink";

export const metadata: Metadata = { title: "Family settings" };

export default function SettingsPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader />
      </Suspense>
      <SlimBand />
      <main className="mx-auto grid w-full max-w-[640px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6">
        <Link
          href="/"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 justify-self-start font-bold text-ink-soft no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <h1>Family settings</h1>
        <Suspense fallback={<PanelLoading label="Loading family settings" />}>
          <InviteSettings />
        </Suspense>
      </main>
    </>
  );
}

async function InviteSettings() {
  const family = await getMyFamily();
  if (!family) redirect("/");
  const { token } = await getInviteSettings(family.id);
  return (
    <Card className="grid gap-4 p-[18px] laptop:p-6">
      <div>
        <h2 className="font-display text-section">Invite link</h2>
        <p className="mt-1 wrap-anywhere text-ink-soft">
          Anyone with this link can join the {family.name} family. Share it in the family chat.
        </p>
      </div>
      {token ? (
        <CopyInviteLink url={`${await requestOrigin()}/join/${token}`} />
      ) : (
        <p className="text-ink-soft">There&apos;s no working invite link right now.</p>
      )}
      <form action={resetInvite} className="grid gap-2 border-t-2 border-line pt-4">
        <input type="hidden" name="familyId" value={family.id} />
        <p className="text-label text-ink-soft">
          {token
            ? "Shared it somewhere it shouldn't be? Resetting turns the old link off right away."
            : "Make a new link to invite people."}
        </p>
        <button type="submit" className={cx(buttonClasses("quiet", "sm"), "justify-self-start")}>
          {token ? "Reset link" : "Make a new link"}
        </button>
      </form>
    </Card>
  );
}
