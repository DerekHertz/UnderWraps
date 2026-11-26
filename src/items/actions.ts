"use server";

import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { isForeignKeyViolation } from "@/db/errors";
import type { ItemId, MemberId } from "@/db/ids";
import { memberIdInput } from "@/kids/input";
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
// form names), and canEditList decides before any write. A client-sent item or kid id only names
// the target; it never grants access.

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
  const list = itemId
    ? await requireListOfItem(editor, itemId)
    : await requireListOfMember(editor, (await addTarget(formData)) ?? editor.id);

  const values = itemFormValues(formData);
  const input = itemInput.safeParse(values);
  if (!input.success) return { status: "invalid", errors: itemFieldErrors(input.error), values };

  const db = await getDb();
  if (itemId) {
    if (!(await updateItem(db, list, itemId, input.data))) notFound();
  } else {
    // The list went away after canEditList said yes: its owner left or was removed (#50).
    await addItem(db, list, input.data).catch((error: unknown) => {
      if (isForeignKeyViolation(error)) notFound();
      throw error;
    });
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
  const list = await requireListOfItem(editor, itemId.data);
  if (!(await deleteItem(await getDb(), list, itemId.data))) notFound();
  refresh();
}
