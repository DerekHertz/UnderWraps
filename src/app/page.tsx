import { Suspense } from "react";
import { APP_NAME } from "@/config/app";
import { SignedInHeader } from "./SignedInHeader";

export default function Home() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader />
      </Suspense>
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-cobalt">{APP_NAME}</h1>
        <p className="text-lead text-ink-2">Wishlists for the whole family, no duplicate gifts.</p>
      </main>
    </>
  );
}
