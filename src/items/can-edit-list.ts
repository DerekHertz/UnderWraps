import "server-only";
import type { FamilyId, ListId, MemberId } from "@/db/ids";

/** The member doing the edit, as the session resolved them (never a client-sent id). */
export type ListEditor = { id: MemberId; familyId: FamilyId };

/** A wishlist as stored: whose it is and which family it lives in. */
export type EditableList = { id: ListId; memberId: MemberId; familyId: FamilyId };

/**
 * Who may add, change or remove wishes on `list`. Every item mutation asks this first.
 *
 * M1 (#7): the list's owner, inside their own family. #6 adds the second case here, an adult who
 * manages the kid that owns the list (`kid_managers`); it is async so that lookup fits.
 */
export async function canEditList(actor: ListEditor, list: EditableList): Promise<boolean> {
  return actor.familyId === list.familyId && actor.id === list.memberId;
}
