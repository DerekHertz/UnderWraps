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

// A client-sent item or kid id only names the target; it never grants access. The write checks
// again inside withEditableList, so a leave or removal that lands first wins with a 404 (#50).

export type ItemFormState =
  | { status: "idle" }
  | { status: "invalid"; errors: ItemFieldErrors; values: ItemFormValues }
  | { status: "saved" };

/**
 * Adds (no `itemId`) or edits a wish; an add goes on `kidId`'s list when given. Someone who may not
 * edit the list gets a 404 before any word about their input; bad input gets a message per field.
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

async function editTarget(formData: FormData): Promise<ItemId | null> {
  const raw = formData.get("itemId");
  if (raw === null || raw === "") return null;
  const itemId = itemIdInput.safeParse(raw);
  if (!itemId.success) notFound();
  return itemId.data;
}

async function addTarget(formData: FormData): Promise<MemberId | null> {
  const raw = formData.get("kidId");
  if (raw === null || raw === "") return null;
  const memberId = memberIdInput.safeParse(raw);
  if (!memberId.success) notFound();
  return memberId.data;
}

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
