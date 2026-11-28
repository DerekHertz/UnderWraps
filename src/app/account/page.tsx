import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAccount, type Account } from "@/account/queries";
import { signOutToSignIn } from "@/auth/actions";
import { SHOPPING_PATH } from "@/claims/paths";
import { APP_NAME } from "@/config/app";
import { buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { Skeleton } from "@/ui/Skeleton";
import { mainNav } from "../nav";
import { SignedInHeader } from "../SignedInHeader";
import { DisplayNameForm } from "./DisplayNameForm";
import { LeaveFamily } from "./LeaveFamily";
import { LeftFamilyKept } from "./LeftFamilyKept";

export const metadata: Metadata = { title: `Account · ${APP_NAME}` };

export default function AccountPage() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={mainNav()} accountCurrent />
      </Suspense>
      <main className="mx-auto grid w-full max-w-[640px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6">
        <Link
          href="/"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 justify-self-start font-bold text-ink-2 no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <h1>Your account</h1>
        <LeftFamilyKept>
          <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
            <AccountDetails />
          </Suspense>
        </LeftFamilyKept>
      </main>
    </>
  );
}

async function AccountDetails() {
  const { email, family } = await getAccount();
  return (
    <>
      <Card className="grid gap-4 p-[18px] laptop:p-6">
        <section aria-labelledby="google-heading">
          <h2 id="google-heading" className="font-display text-section">
            Google account
          </h2>
          <p className="mt-1 wrap-anywhere text-ink-2">
            Signed in as <b className="text-ink">{email ?? "a Google account with no email"}</b>
          </p>
        </section>
        <form action={signOutToSignIn} className="border-t-2 border-line pt-4">
          <button type="submit" className={buttonClasses("secondary", "sm")}>
            <Icon name="signOut" />
            <span>Sign out</span>
          </button>
        </form>
      </Card>
      {family ? <FamilyCard family={family} /> : <NoFamilyCard />}
    </>
  );
}

/** You in your family: its name and the name everyone there sees you by. */
function FamilyCard({ family }: { family: NonNullable<Account["family"]> }) {
  return (
    <Card className="grid gap-4 p-[18px] laptop:p-6">
      <section aria-labelledby="family-heading">
        <h2 id="family-heading" className="font-display text-section">
          Your family
        </h2>
        <p className="mt-1 wrap-anywhere text-ink-2">
          You&apos;re in <b className="text-ink">the {family.name} family</b>.
        </p>
      </section>
      <DisplayNameForm memberId={family.me.id} displayName={family.me.displayName} />
      <Link
        href={SHOPPING_PATH}
        className={cx(buttonClasses("secondary", "sm"), "justify-self-start")}
      >
        <Icon name="bag" />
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
    <Card className="grid gap-3 p-[18px] laptop:p-6">
      <h2 className="font-display text-section">No family yet</h2>
      <p className="text-ink-2">
        Start one, or open the invite link someone in your family shared.
      </p>
      <Link href="/" className={cx(buttonClasses("secondary", "sm"), "justify-self-start")}>
        Start your family
      </Link>
    </Card>
  );
}
