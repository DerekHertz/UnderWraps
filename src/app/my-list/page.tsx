import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { APP_NAME } from "@/config/app";
import { getMyFamily } from "@/family/queries";
import { getMyListEditor } from "@/items/editor";
import { KIDS_PATH } from "@/kids/paths";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../SignedInHeader";
import { MyListEditor } from "./MyListEditor";

export const metadata: Metadata = { title: `My list · ${APP_NAME}` };

const NAV = [
  { href: "/", label: "Family" },
  { href: "/my-list", label: "My list", current: true },
  { href: KIDS_PATH, label: "Kids" },
];

export default function MyListPage() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={NAV} />
      </Suspense>
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Suspense fallback={<Skeleton className="mt-2 h-64 w-full rounded-lg" />}>
          <MyList />
        </Suspense>
      </main>
    </>
  );
}

/** The signed-in member's own wishes. No family yet: home, where they can start one. */
async function MyList() {
  if (!(await getMyFamily())) redirect("/");
  const { items } = await getMyListEditor();
  return <MyListEditor items={items} />;
}
