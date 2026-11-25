import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { APP_NAME } from "@/config/app";
import { getKidListEditor } from "@/items/editor";
import { memberIdInput } from "@/kids/input";
import { KIDS_PATH } from "@/kids/paths";
import { Icon } from "@/ui/icons";
import { Skeleton } from "@/ui/Skeleton";
import { MyListEditor } from "../../../my-list/MyListEditor";
import { SignedInHeader } from "../../../SignedInHeader";

export const metadata: Metadata = { title: `Edit a kid's list · ${APP_NAME}` };

const NAV = [
  { href: "/", label: "Family" },
  { href: "/my-list", label: "My list" },
  { href: KIDS_PATH, label: "Kids", current: true },
];

/** "Edit {kid}'s list": the My list editor, on a kid's list, for the adult who manages them. */
export default function KidListPage({ params }: PageProps<"/members/[memberId]/edit">) {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={NAV} />
      </Suspense>
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Link
          href={KIDS_PATH}
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-2 no-underline"
        >
          <Icon name="back" />
          <span>Kids</span>
        </Link>
        <Suspense fallback={<Skeleton className="mt-2 h-64 w-full rounded-lg" />}>
          <KidList params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function KidList({ params }: Pick<PageProps<"/members/[memberId]/edit">, "params">) {
  const kidId = memberIdInput.safeParse((await params).memberId);
  if (!kidId.success) notFound();
  const { kid, items } = await getKidListEditor(kidId.data);
  return <MyListEditor items={items} kid={kid} />;
}
