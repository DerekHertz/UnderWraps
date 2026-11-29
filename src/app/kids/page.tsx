import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMyFamily } from "@/family/queries";
import { getKidsIManage } from "@/kids/queries";
import { Icon } from "@/ui/icons";
import { PanelLoading } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { SlimBand } from "@/ui/shell/Band";
import { KidsManager } from "./KidsManager";

export const metadata: Metadata = { title: "Kids I manage" };

export default function KidsPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader />
      </Suspense>
      <SlimBand />
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Link
          href="/"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-soft no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <Suspense
          fallback={
            <PanelLoading label="Loading your kids" className="mt-2 h-64 w-full rounded-panel" />
          }
        >
          <Kids />
        </Suspense>
      </main>
    </>
  );
}

/** The kids the signed-in adult manages. No family yet: home, where they can start one. */
async function Kids() {
  if (!(await getMyFamily())) redirect("/");
  return <KidsManager kids={await getKidsIManage()} />;
}
