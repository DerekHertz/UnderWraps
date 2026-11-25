import "server-only";
import { notFound, redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import type { ItemId } from "@/db/ids";
import { getMyFamily } from "@/family/queries";
import { canEditList, type EditableList, type ListEditor } from "./can-edit-list";
import { itemsOnList, listOfItem, listOfMember, type EditorItem } from "./store";

// Where every editor request starts: the signed-in member, from the session alone. Signed out goes
// to sign-in; signed in without a family, or not allowed to edit, is a 404.

export const MY_LIST_PATH = "/my-list";

/** The signed-in member, or a redirect to sign-in / a 404 when there is none. */
export async function requireEditor(): Promise<ListEditor> {
  if (!(await getCurrentUser())) redirect(signInRedirectPath(MY_LIST_PATH, ""));
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  if (!me) notFound();
  return { id: me.id, familyId: me.familyId };
}

/** The editor's own list, which it may always edit. */
export async function requireOwnList(editor: ListEditor): Promise<EditableList> {
  const list = await listOfMember(await getDb(), editor.id);
  if (!list || !(await canEditList(editor, list))) notFound();
  return list;
}

/** The list `itemId` is on, if the editor may edit it; a 404 for unknown items and other lists. */
export async function requireListOfItem(editor: ListEditor, itemId: ItemId): Promise<EditableList> {
  const list = await listOfItem(await getDb(), itemId);
  if (!list || !(await canEditList(editor, list))) notFound();
  return list;
}

/** What `/my-list` shows: the signed-in member's own wishes. Never any claim. */
export async function getMyListEditor(): Promise<{ items: EditorItem[] }> {
  const list = await requireOwnList(await requireEditor());
  return { items: await itemsOnList(await getDb(), list) };
}
