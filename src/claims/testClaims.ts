import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import type { ClaimId, MemberId } from "@/db/ids";
import { claims } from "@/db/schema";

/**
 * Test mode only (e2e): the ids of the claims `claimer` made, so the redaction spec can look for
 * them in what the list's owner downloads. Pages show a claim's id only to family members other
 * than the list's owner, who send it back with their claim actions.
 */
export async function claimIdsOf(db: Db, claimer: MemberId): Promise<ClaimId[]> {
  const rows = await db
    .select({ id: claims.id })
    .from(claims)
    .where(eq(claims.claimerMemberId, claimer))
    .orderBy(claims.createdAt);
  return rows.map((r) => r.id);
}
