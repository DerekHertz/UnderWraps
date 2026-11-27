import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { APP_NAME } from "@/config/app";
import { memberIdInput } from "@/kids/input";
import { ImportScreen } from "../../../my-list/import/ImportScreen";

export const metadata: Metadata = { title: `Add wishes from links · ${APP_NAME}` };

/** The import screen (#59) on a kid's list, for the adult who manages them; anyone else gets a 404. */
export default function KidImportPage({ params }: PageProps<"/members/[memberId]/import">) {
  return (
    <ImportScreen
      kidId={params.then(({ memberId }) => {
        const kidId = memberIdInput.safeParse(memberId);
        if (!kidId.success) notFound();
        return kidId.data;
      })}
    />
  );
}
