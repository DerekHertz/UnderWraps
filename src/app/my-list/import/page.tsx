import type { Metadata } from "next";
import { ImportScreen } from "./ImportScreen";

export const metadata: Metadata = { title: "Add wishes from links" };

export default function ImportPage() {
  return <ImportScreen kidId={Promise.resolve(null)} current="my-list" />;
}
