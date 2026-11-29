import type { Metadata } from "next";
import { ImportScreen } from "./ImportScreen";

export const metadata: Metadata = { title: "Add wishes from links" };

/** Paste links, review the drafts, add them to My list (#59). */
export default function ImportPage() {
  return <ImportScreen kidId={Promise.resolve(null)} current="my-list" />;
}
