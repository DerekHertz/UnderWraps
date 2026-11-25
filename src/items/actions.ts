"use server";

import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import type { ItemId } from "@/db/ids";
import { requireEditor, requireListOfItem, requireOwnList } from "./editor";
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
// comes from the database (the item's own list, or the actor's), and canEditList decides before
// any write. A client-sent item id only names the target; it never grants access.

export type ItemFormState =
  | { status: "idle" }
  | { status: "invalid"; errors: ItemFieldErrors; values: ItemFormValues }
  | { status: "saved" };

/** Add (no `itemId`) or edit (`itemId`) a wish. Bad input comes back with a message per field. */
export async function saveItem(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const editor = await requireEditor();
  const itemId = await editTarget(formData);
  const list = itemId ? await requireListOfItem(editor, itemId) : await requireOwnList(editor);

  const values = itemFormValues(formData);
  const input = itemInput.safeParse(values);
  if (!input.success) return { status: "invalid", errors: itemFieldErrors(input.error), values };

  const db = await getDb();
  if (itemId) {
    if (!(await updateItem(db, list, itemId, input.data))) notFound();
  } else {
    await addItem(db, list, input.data);
  }
  refresh();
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

/** Remove a wish, after the confirm step on the page. */
export async function removeItem(formData: FormData): Promise<void> {
  const editor = await requireEditor();
  const itemId = itemIdInput.safeParse(formData.get("itemId"));
  if (!itemId.success) notFound();
  const list = await requireListOfItem(editor, itemId.data);
  if (!(await deleteItem(await getDb(), list, itemId.data))) notFound();
  refresh();
}
