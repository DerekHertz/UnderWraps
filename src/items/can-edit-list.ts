import "server-only";
import { getDb } from "@/db";
import type { AdultMember } from "@/auth/current";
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
 * Every item mutation asks this first.
 */
export async function canEditList(actor: AdultMember, list: EditableList): Promise<boolean> {
  if (actor.familyId !== list.familyId) return false;
  if (list.ownerKind === "adult") return actor.id === list.memberId;
  return managesKid(await getDb(), actor, list.memberId);
}
