import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isDevUiEnabled } from "./gate";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function DevLayout({ children }: LayoutProps<"/dev">) {
  if (!isDevUiEnabled({ NODE_ENV: process.env.NODE_ENV, GIFT_DEV_UI: process.env.GIFT_DEV_UI })) {
    notFound();
  }
  return children;
}
