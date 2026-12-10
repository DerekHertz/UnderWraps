import type { Metadata } from "next";
import { DemoApp } from "@/demo/DemoApp";

export const metadata: Metadata = {
  title: "Demo",
  description:
    "Try Under Wraps with a made-up family: pick a gift, then see the list as its owner.",
};

/**
 * The public demo (DER-107): open to anyone signed out (src/auth/paths.ts isPublicPath). Static:
 * the sample family is in the bundle and every claim lives in the visitor's browser, so this page
 * reads no session and no database, and has no server action (src/demo/imports.test.ts).
 */
export default function DemoPage() {
  return <DemoApp />;
}
