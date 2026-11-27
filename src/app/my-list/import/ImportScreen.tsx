import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import type { MemberId } from "@/db/ids";
import { getImportScreen } from "@/drafts/queries";
import { getMyFamily } from "@/family/queries";
import { kidListPath } from "@/kids/paths";
import { MY_LIST_PATH } from "@/lists/paths";
import { Icon } from "@/ui/icons";
import { Skeleton } from "@/ui/Skeleton";
import { SignedInHeader } from "../../SignedInHeader";
import { ImportWishes } from "./ImportWishes";

const NAV = [
  { href: "/", label: "Family" },
  { href: MY_LIST_PATH, label: "My list" },
];

/** The import screen (#59) for your own list (`kidId` null) or a kid's you manage. */
export function ImportScreen({ kidId }: { kidId: Promise<MemberId | null> }) {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={NAV} />
      </Suspense>
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Suspense fallback={<Skeleton className="mt-2 h-64 w-full rounded-lg" />}>
          <Import kidId={kidId} />
        </Suspense>
      </main>
    </>
  );
}

async function Import({ kidId: kidIdPromise }: { kidId: Promise<MemberId | null> }) {
  const kidId = await kidIdPromise;
  if (kidId === null && !(await getMyFamily())) redirect("/");
  const { kid, drafts } = await getImportScreen(kidId);
  const listHref = kid ? kidListPath(kid.id) : MY_LIST_PATH;
  return (
    <>
      <Link
        href={listHref}
        className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-2 no-underline"
      >
        <Icon name="back" />
        <span>{kid ? `${kid.displayName}'s list` : "My list"}</span>
      </Link>
      <ImportWishes drafts={drafts} kid={kid ?? undefined} listHref={listHref} />
    </>
  );
}
