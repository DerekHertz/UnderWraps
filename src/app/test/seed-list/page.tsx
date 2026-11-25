import { notFound } from "next/navigation";
import { isSeedEnabled } from "@/lists/testSeed";
import { seedListAction } from "@/lists/testSeedAction";

/** Test mode only: the form e2e posts list seeds through (src/lists/testSeed.ts). 404 otherwise. */
export default function SeedListPage() {
  if (!isSeedEnabled()) notFound();
  return (
    <main className="p-4">
      <form action={seedListAction} aria-label="Seed list" className="grid gap-2">
        <textarea name="seed" aria-label="Seed JSON" required className="h-40 border-2" />
        <button type="submit">Seed</button>
      </form>
    </main>
  );
}
