import "server-only";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { FamilyId, ItemId, ListId, MemberId } from "@/db/ids";
import type { MemberKind } from "@/db/schema";
import { asFamilyAdult } from "@/family/lock";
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
 * not edit it, or no longer may once the family is locked: a leave or remove of the actor, the
 * kid's removal or the family's deletion committed first. Every wish add, edit and delete goes
 * through here.
 *
 * An ordinary write (src/family/lock.ts): the family row FOR SHARE, then canEditList, then the
 * write. Every change to who is in the family or who manages a kid waits for it, or happened
 * before it and is what canEditList sees.
 */
export function withEditableList<T>(
  db: Db,
  actor: AdultMember,
  target: ListTarget,
  write: (tx: Db, list: EditableList) => Promise<T>,
): Promise<T | null> {
  return asFamilyAdult(db, actor, "write", async (tx) => {
    const list =
      "itemId" in target
        ? await listOfItem(tx, target.itemId)
        : await listOfMember(tx, target.memberId);
    if (!list || !(await canEditList(tx, actor, list))) return null;
    return write(tx, list);
  });
}
