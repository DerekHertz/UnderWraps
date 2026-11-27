import "server-only";
import { eq, and } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { FamilyId, ItemId, ListId, MemberId } from "@/db/ids";
import { members, type MemberKind } from "@/db/schema";
import { lockActingAdult } from "@/family/store";
import { managesKid } from "@/kids/store";
import { listOfItem, listOfMember } from "./store";

/** A wishlist as stored: whose it is, what kind of member they are, and which family it is in. */
export type EditableList = {
  id: ListId;
  memberId: MemberId;
  ownerKind: MemberKind;
  familyId: FamilyId;
};

/**
 * Who may add, change or remove wishes on `list`, inside the list's own family: an adult's list
 * only by that adult, a kid's list only by the adult who manages the kid (`kid_managers`, #6).
 * The owner's kind comes from the database, so a kid's id posing as the actor is never the owner.
 * Pages ask this to decide what to show; a write asks it again inside withEditableList.
 */
export async function canEditList(
  db: Db,
  actor: AdultMember,
  list: EditableList,
): Promise<boolean> {
  if (actor.familyId !== list.familyId) return false;
  if (list.ownerKind === "adult") return actor.id === list.memberId;
  return managesKid(db, actor, list.memberId);
}

/** Which list a wish write is on: a member's (an add), or the one an item is on (edit, delete). */
export type ListTarget = { memberId: MemberId } | { itemId: ItemId };

/**
 * Runs `write` on the list `target` names in one transaction that holds `actor`'s right to edit
 * that list until it commits, and returns its result. Null, with nothing written, when they may
 * not edit it, or no longer may by the time the locks are held: a leave or remove of the actor, or
 * the kid's deletion, committed first. Every wish add, edit and delete goes through here.
 *
 * Lock order (src/family/store.ts): the actor's member row FOR KEY SHARE (step 4), then, on a
 * kid's list, the kid's row FOR SHARE (step 5), then canEditList, then the write (step 6). Leaving
 * and removing lock the departing adult FOR UPDATE and their kids FOR NO KEY UPDATE, deleting a kid
 * locks the kid, and so does any change to a kid's managers, so each of those either waits for the
 * write to commit or makes it see the right gone. FOR SHARE (not KEY SHARE) on the kid is what
 * keeps the manager link that canEditList reads from changing under the write.
 */
export function withEditableList<T>(
  db: Db,
  actor: AdultMember,
  target: ListTarget,
  write: (tx: Db, list: EditableList) => Promise<T>,
): Promise<T | null> {
  return db.transaction(async (tx) => {
    if (!(await lockActingAdult(tx, actor))) return null;
    const list =
      "itemId" in target
        ? await listOfItem(tx, target.itemId)
        : await listOfMember(tx, target.memberId);
    if (!list) return null;
    if (list.ownerKind === "kid" && !(await lockKid(tx, list.memberId))) return null;
    if (!(await canEditList(tx, actor, list))) return null;
    return write(tx, list);
  });
}

/** Step 5 for a wish write: the kid's row FOR SHARE, or false once the kid is gone. */
async function lockKid(tx: Db, kidId: MemberId): Promise<boolean> {
  const [kid] = await tx
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.id, kidId), eq(members.kind, "kid")))
    .for("share");
  return kid !== undefined;
}
