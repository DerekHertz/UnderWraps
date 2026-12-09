import { and, eq } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { MemberId } from "@/db/ids";
import { members } from "@/db/schema";
import { asFamilyAdult } from "@/family/lock";

/** Renames `me` only when `memberId` is `me.id`; otherwise changes nothing and returns false. */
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
