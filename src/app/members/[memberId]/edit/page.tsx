import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getKidListEditor } from "@/items/editor";
import { memberIdInput } from "@/kids/input";
import { clothFor } from "@/ui/cloth/cloth";
import { ListEditorSkeleton } from "@/ui/shell/RouteLoading";
import { MyListEditor } from "../../../my-list/MyListEditor";
import { SignedInHeader } from "../../../SignedInHeader";

export const metadata: Metadata = { title: "Edit a kid's list" };

/** "Edit {kid}'s list": the My list editor, on a kid's list, for the adult who manages them. */
export default function KidListPage({ params }: PageProps<"/members/[memberId]/edit">) {
  return (
    <>
      <Suspense>
        <SignedInHeader />
      </Suspense>
      <main>
        <Suspense fallback={<ListEditorSkeleton label="Loading their list" back />}>
          <KidList params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function KidList({ params }: Pick<PageProps<"/members/[memberId]/edit">, "params">) {
  const kidId = memberIdInput.safeParse((await params).memberId);
  if (!kidId.success) notFound();
  const { kid, items, draftsWaiting } = await getKidListEditor(kidId.data);
  return (
    <MyListEditor items={items} cloth={clothFor(kid.id)} kid={kid} draftsWaiting={draftsWaiting} />
  );
}
