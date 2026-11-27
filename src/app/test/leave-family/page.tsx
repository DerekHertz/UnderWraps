import { notFound } from "next/navigation";
import { isSeedEnabled } from "@/lists/testSeed";
import { leaveFamilyAction } from "@/lists/testLeaveAction";

/** Test mode only: the signed-in member leaves their family (src/lists/testLeaveAction.ts). */
export default function LeaveFamilyPage() {
  if (!isSeedEnabled()) notFound();
  return (
    <main className="p-4">
      <form action={leaveFamilyAction} aria-label="Leave family">
        <button type="submit">Leave family</button>
      </form>
    </main>
  );
}
