import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMyFamily } from "@/family/queries";
import { getKidsIManage } from "@/kids/queries";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { KidsManager } from "./KidsManager";

export const metadata: Metadata = { title: "Kids I manage" };

export default function KidsPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader />
      </Suspense>
      <main>
        <Band back={{ href: "/", label: "Family" }}>
          <div className="band-row">
            <div className="min-w-0">
              <h1>Kids I manage</h1>
              <p className="band-sub max-w-[52ch]">
                Kids don&apos;t sign in. Add them here and keep their wishlists for them.
              </p>
            </div>
          </div>
        </Band>
        <SnowSheet>
          <Suspense fallback={<Skeleton className="h-64 w-full rounded-panel" />}>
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
