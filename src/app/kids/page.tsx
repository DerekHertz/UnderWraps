import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMyFamily } from "@/family/queries";
import { getKidsIManage } from "@/kids/queries";
import { KidsSkeleton } from "@/ui/shell/RouteLoading";
import { SignedInHeader } from "../SignedInHeader";
import { SnowSheet } from "@/ui/shell/Band";
import { KidsBand } from "./KidsBand";
import { KidsManager } from "./KidsManager";

export const metadata: Metadata = { title: "Kids I manage" };

export default function KidsPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader />
      </Suspense>
      <main>
        <KidsBand />
        <SnowSheet>
          <Suspense fallback={<KidsSkeleton />}>
            <Kids />
          </Suspense>
        </SnowSheet>
      </main>
    </>
  );
}

/** The kids the signed-in adult manages. No family yet: home, where they can start one. */
async function Kids() {
  if (!(await getMyFamily())) redirect("/");
  return <KidsManager kids={await getKidsIManage()} />;
}
