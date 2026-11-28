import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAccount, type Account } from "@/account/queries";
import { signOutToSignIn } from "@/auth/actions";
import { SHOPPING_PATH } from "@/claims/paths";
import { buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { clothFor } from "@/ui/cloth/cloth";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { DisplayNameForm } from "./DisplayNameForm";
import { LeaveFamily } from "./LeaveFamily";
import { LeftFamilyKept } from "./LeftFamilyKept";

export const metadata: Metadata = { title: "Account" };

const BACK = { href: "/", label: "Family" };

/** Your account, under your own cloth: your Google account, your name in the family, leaving. */
export default function AccountPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader current="account" />
      </Suspense>
      <main>
        <LeftFamilyKept>
          <Suspense fallback={<AccountLoading />}>
            <AccountDetails />
          </Suspense>
        </LeftFamilyKept>
      </main>
    </>
  );
}

function Title() {
  return <h1>Your account</h1>;
}

function AccountLoading() {
  return (
    <>
      <Band back={BACK}>
        <Title />
      </Band>
      <SnowSheet className="max-w-[640px]">
        <Skeleton className="h-64 w-full rounded-panel" />
      </SnowSheet>
    </>
  );
}

async function AccountDetails() {
  const { email, family } = await getAccount();
  return (
    <>
      {/* Your page wears your cloth, the one the family sees on your bundle. */}
      <Band back={BACK} cloth={family ? clothFor(family.me.id) : undefined}>
        <Title />
        <p className="band-sub wrap-anywhere">
          {family ? `${family.me.displayName}, in the ${family.name} family` : "No family yet"}
        </p>
      </Band>
      <SnowSheet className="grid max-w-[640px] gap-4">
        <Card data-account-card className="grid gap-4 p-[18px] laptop:p-6">
          <section aria-labelledby="google-heading">
            <h2 id="google-heading" className="font-display text-section">
              Google account
            </h2>
            <p className="mt-1 wrap-anywhere text-ink-soft">
              Signed in as <b className="text-ink">{email ?? "a Google account with no email"}</b>
            </p>
          </section>
          <form action={signOutToSignIn} className="border-t border-line pt-4">
            <button type="submit" className={buttonClasses("quiet", "sm")}>
              <Icon name="signOut" size={18} />
              <span>Sign out</span>
            </button>
          </form>
        </Card>
        {family ? <FamilyCard family={family} /> : <NoFamilyCard />}
      </SnowSheet>
    </>
  );
}

/** You in your family: its name and the name everyone there sees you by. */
function FamilyCard({ family }: { family: NonNullable<Account["family"]> }) {
  return (
    <Card data-account-card className="grid gap-4 p-[18px] laptop:p-6">
      <section aria-labelledby="family-heading">
        <h2 id="family-heading" className="font-display text-section">
          Your family
        </h2>
        <p className="mt-1 wrap-anywhere text-ink-soft">
          You&apos;re in <b className="text-ink">the {family.name} family</b>.
        </p>
      </section>
      <DisplayNameForm memberId={family.me.id} displayName={family.me.displayName} />
      <Link href={SHOPPING_PATH} className={cx(buttonClasses("quiet", "sm"), "justify-self-start")}>
        <Icon name="bag" size={18} />
        <span>My shopping list</span>
      </Link>
      <LeaveFamily
        family={{ id: family.id, name: family.name }}
        memberId={family.me.id}
        preview={family.leave}
      />
    </Card>
  );
}

function NoFamilyCard() {
  return (
    <Card data-account-card className="grid gap-3 p-[18px] laptop:p-6">
      <h2 className="font-display text-section">No family yet</h2>
      <p className="text-ink-soft">
        Start one, or open the invite link someone in your family shared.
      </p>
      <Link href="/" className={cx(buttonClasses("quiet", "sm"), "justify-self-start")}>
        Start your family
      </Link>
    </Card>
  );
}
