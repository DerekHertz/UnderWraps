import "server-only";
import { getDb } from "@/db";
import type { FamilyId, ListId, MemberId } from "@/db/ids";
import { managesKid } from "@/kids/store";

/** The member doing the edit, as the session resolved them (never a client-sent id). */
export type ListEditor = { id: MemberId; familyId: FamilyId };

/** A wishlist as stored: whose it is and which family it lives in. */
export type EditableList = { id: ListId; memberId: MemberId; familyId: FamilyId };

/**
 * Who may add, change or remove wishes on `list`, inside the list's own family: its owner, or the
 * adult who manages the kid that owns it (`kid_managers`, #6). Every item mutation asks this first.
 */
export async function canEditList(actor: ListEditor, list: EditableList): Promise<boolean> {
  if (actor.familyId !== list.familyId) return false;
  if (actor.id === list.memberId) return true;
  return managesKid(await getDb(), actor, list.memberId);
}
