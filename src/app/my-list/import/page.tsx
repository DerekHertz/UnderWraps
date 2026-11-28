import type { Metadata } from "next";
import { APP_NAME } from "@/config/app";
import { ImportScreen } from "./ImportScreen";

export const metadata: Metadata = { title: `Add wishes from links · ${APP_NAME}` };

/** Paste links, review the drafts, add them to My list (#59). */
export default function ImportPage() {
  return <ImportScreen kidId={Promise.resolve(null)} />;
}
