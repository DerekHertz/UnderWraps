import { and, eq, ne } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import { isForeignKeyViolation } from "@/db/errors";
import type { MemberId, OffListGiftId } from "@/db/ids";
import { members, offListGifts } from "@/db/schema";
import { asFamilyAdult } from "@/family/lock";
import type { OffListInput } from "./input";

// Writing gifts bought off someone's list (DER-90), on any database handle. The actor comes from
// the session; a client-sent id only names the recipient or the gift. Each write answers true or
// false and nothing more, so a refusal can't tell "yours to see" from "doesn't exist":
// - anyone in the family but the recipient may record a gift for them (a kid's managers too);
// - only the giver edits or deletes it. A recipient who guesses an id gets the same false as for
//   an id that names nothing.
//
// Each write is one transaction under the family lock in "write" mode (src/family/lock.ts), which
// rechecks that the actor is still an adult in the family. Leaving or removing either member takes
// the lock in "membership" mode and cascades their gifts away, so a write either lands before it
// or finds them gone.

/** Whether `recipient` is someone else in the actor's family: who the actor may record a gift for. */
export async function canGiveTo(db: Db, actor: AdultMember, recipient: MemberId): Promise<boolean> {
  const [row] = await db
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.id, recipient),
        eq(members.familyId, actor.familyId),
        ne(members.id, actor.id),
      ),
    );
  return row !== undefined;
}

/** Whether `giftId` is one the actor gave, in their family. */
export async function isGiverOf(db: Db, actor: AdultMember, giftId: OffListGiftId) {
  const [row] = await db
    .select({ id: offListGifts.id })
    .from(offListGifts)
    .where(mine(actor, giftId));
  return row !== undefined;
}

function mine(actor: AdultMember, giftId: OffListGiftId) {
  return and(
    eq(offListGifts.id, giftId),
    eq(offListGifts.giverMemberId, actor.id),
    eq(offListGifts.familyId, actor.familyId),
  );
}

async function write(db: Db, actor: AdultMember, run: (tx: Db) => Promise<boolean>) {
  try {
    return (await asFamilyAdult(db, actor, "write", run)) ?? false;
  } catch (error) {
    if (isForeignKeyViolation(error)) return false;
    throw error;
  }
}

/** `actor` records a gift they bought for `recipient`. False for anyone they can't give to. */
export function addOffListGift(
  db: Db,
  actor: AdultMember,
  recipient: MemberId,
  input: OffListInput,
): Promise<boolean> {
  return write(db, actor, async (tx) => {
    if (!(await canGiveTo(tx, actor, recipient))) return false;
    await tx.insert(offListGifts).values({
      familyId: actor.familyId,
      recipientMemberId: recipient,
      giverMemberId: actor.id,
      title: input.title,
      note: input.note,
      url: input.url,
    });
    return true;
  });
}

/** The giver changes their gift. False for a gift that isn't theirs or is gone. */
export function updateOffListGift(
  db: Db,
  actor: AdultMember,
  giftId: OffListGiftId,
  input: OffListInput,
): Promise<boolean> {
  return write(db, actor, async (tx) => {
    const updated = await tx
      .update(offListGifts)
      .set({ title: input.title, note: input.note, url: input.url })
      .where(mine(actor, giftId))
      .returning({ id: offListGifts.id });
    return updated.length === 1;
  });
}

/** The giver deletes their gift. False for a gift that isn't theirs or is gone. */
export function deleteOffListGift(
  db: Db,
  actor: AdultMember,
  giftId: OffListGiftId,
): Promise<boolean> {
  return write(db, actor, async (tx) => {
    const deleted = await tx
      .delete(offListGifts)
      .where(mine(actor, giftId))
      .returning({ id: offListGifts.id });
    return deleted.length === 1;
  });
}
