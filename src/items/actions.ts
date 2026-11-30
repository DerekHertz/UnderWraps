"use server";

import { notFound } from "next/navigation";
import { getDb } from "@/db";
import type { ItemId, MemberId } from "@/db/ids";
import { memberIdInput } from "@/kids/input";
import { refreshTabs } from "@/perf/tabCache";
import { withEditableList, type ListTarget } from "./can-edit-list";
import { requireEditor, requireListOfItem, requireListOfMember } from "./editor";
import {
  itemFieldErrors,
  itemFormValues,
  itemIdInput,
  itemInput,
  type ItemFieldErrors,
  type ItemFormValues,
} from "./input";
import { addItem, deleteItem, updateItem } from "./store";

// Wish server actions. Each is a public POST endpoint: the actor comes from the session, the list
// comes from the database (the item's own list; for an add, the actor's own or that of the kid the
// form names), and canEditList decides. A client-sent item or kid id only names the target; it
// never grants access. The write runs inside withEditableList, which checks again under the family
// lock it holds to commit, so a leave or removal that lands between the check and the write wins
// with a 404 instead of the write going through anyway (#50).

export type ItemFormState =
  | { status: "idle" }
  | { status: "invalid"; errors: ItemFieldErrors; values: ItemFormValues }
  | { status: "saved" };

/**
 * Add (no `itemId`) or edit (`itemId`) a wish. An add goes on the actor's own list, or on the list
 * of `kidId` (a kid they manage). Bad input comes back with a message per field.
 */
export async function saveItem(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const editor = await requireEditor();
  const itemId = await editTarget(formData);
  const target: ListTarget = itemId
    ? { itemId }
    : { memberId: (await addTarget(formData)) ?? editor.id };
  // Someone who may not edit the list gets a 404 before any word about their input.
  if ("itemId" in target) await requireListOfItem(editor, target.itemId);
  else await requireListOfMember(editor, target.memberId);

  const values = itemFormValues(formData);
  const input = itemInput.safeParse(values);
  if (!input.success) return { status: "invalid", errors: itemFieldErrors(input.error), values };

  const saved = await withEditableList(await getDb(), editor, target, (tx, list) =>
    itemId
      ? updateItem(tx, list, itemId, input.data)
      : addItem(tx, list, input.data).then(() => true),
  );
  if (!saved) notFound();
  refreshTabs();
  return { status: "saved" };
}

/** The item an edit names, null for an add, a 404 for anything that isn't an item id. */
async function editTarget(formData: FormData): Promise<ItemId | null> {
  const raw = formData.get("itemId");
  if (raw === null || raw === "") return null;
  const itemId = itemIdInput.safeParse(raw);
  if (!itemId.success) notFound();
  return itemId.data;
}

/** The kid whose list an add names (null: the actor's own), a 404 for anything that isn't an id. */
async function addTarget(formData: FormData): Promise<MemberId | null> {
  const raw = formData.get("kidId");
  if (raw === null || raw === "") return null;
  const memberId = memberIdInput.safeParse(raw);
  if (!memberId.success) notFound();
  return memberId.data;
}

/** Remove a wish, after the confirm step on the page. */
export async function removeItem(formData: FormData): Promise<void> {
  const editor = await requireEditor();
  const itemId = itemIdInput.safeParse(formData.get("itemId"));
  if (!itemId.success) notFound();
  const id = itemId.data;
  const removed = await withEditableList(await getDb(), editor, { itemId: id }, (tx, list) =>
    deleteItem(tx, list, id),
  );
  if (!removed) notFound();
  refreshTabs();
}
