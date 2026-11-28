import { and, eq } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { MemberId } from "@/db/ids";
import { members } from "@/db/schema";
import { asFamilyAdult } from "@/family/lock";

/**
 * Renames `me`, the signed-in adult, in their family. `memberId` is the row the form was shown
 * for: when it isn't `me` (anyone else's id, or a form left open while another Google account
 * signed in) nothing changes and the answer is false.
 */
export async function renameSelf(
  db: Db,
  me: AdultMember,
  memberId: MemberId,
  displayName: string,
): Promise<boolean> {
  if (memberId !== me.id) return false;
  const renamed = await asFamilyAdult(db, me, "write", (tx) =>
    tx
      .update(members)
      .set({ displayName })
      .where(
        and(eq(members.id, me.id), eq(members.familyId, me.familyId), eq(members.kind, "adult")),
      )
      .returning({ id: members.id }),
  );
  return renamed?.length === 1;
}
