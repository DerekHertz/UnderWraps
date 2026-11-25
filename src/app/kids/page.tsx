import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { APP_NAME } from "@/config/app";
import { getMyFamily } from "@/family/queries";
import { KIDS_PATH } from "@/kids/paths";
import { getKidsIManage } from "@/kids/queries";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { KidsManager } from "./KidsManager";

export const metadata: Metadata = { title: `Kids I manage · ${APP_NAME}` };

const NAV = [
  { href: "/", label: "Family" },
  { href: "/my-list", label: "My list" },
  { href: KIDS_PATH, label: "Kids", current: true },
];

export default function KidsPage() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={NAV} />
      </Suspense>
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Suspense fallback={<Skeleton className="mt-2 h-64 w-full rounded-lg" />}>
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
