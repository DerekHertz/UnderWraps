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
      <SignedInHeader />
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

async function Kids() {
  if (!(await getMyFamily())) redirect("/");
  return <KidsManager kids={await getKidsIManage()} />;
}
