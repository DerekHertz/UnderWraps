import "server-only";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { FamilyId, ListId, MemberId } from "@/db/ids";
import type { MemberKind } from "@/db/schema";
import { managesKid } from "@/kids/store";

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
 * Pages ask this to decide what to show; a draft write asks it again under its locks
 * (src/drafts/store.ts, lockListForEdit).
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
