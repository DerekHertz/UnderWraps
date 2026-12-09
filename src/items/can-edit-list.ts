import "server-only";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { FamilyId, ItemId, ListId, MemberId } from "@/db/ids";
import type { MemberKind } from "@/db/schema";
import { asFamilyAdult } from "@/family/lock";
import { managesKid } from "@/kids/store";
import { listOfItem, listOfMember } from "./store";

export type EditableList = {
  id: ListId;
  memberId: MemberId;
  ownerKind: MemberKind;
  familyId: FamilyId;
};

/**
 * Same family only: an adult's list by that adult, a kid's list by an adult who manages them. The
 * owner's kind comes from the database, so the owner-id match grants edit only on an adult's list.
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

export type ListTarget = { memberId: MemberId } | { itemId: ItemId };

/**
 * Holds `actor`'s right to edit the list until `write` commits: the family row FOR SHARE, then
 * canEditList. The wish editor's adds, edits and deletes and draft approvals go through here.
 * Null, with nothing written, when they may not edit it once the family is locked.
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
