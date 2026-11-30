import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCurrentMember } from "@/auth/current";
import { claimIdsOf } from "@/claims/testClaims";
import { getDb } from "@/db";
import { getMyFamily } from "@/family/queries";
import { isSeedEnabled } from "@/lists/testSeed";
import { ViewerSessionKey } from "../../ViewerSessionKey";

/** Test mode only: the signed-in member's claim ids, for e2e/claim-redaction.spec.ts. 404 otherwise. */
export default function MyClaimsPage() {
  return (
    <Suspense>
      <MyClaims />
    </Suspense>
  );
}

async function MyClaims() {
  if (!isSeedEnabled()) notFound();
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  if (!me) notFound();
  const ids = await claimIdsOf(await getDb(), me.id);
  return (
    <main className="p-4">
      <ViewerSessionKey />
      <ul aria-label="My claim ids">
        {ids.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
    </main>
  );
}
