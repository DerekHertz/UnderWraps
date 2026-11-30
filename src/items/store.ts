import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import type { ItemId, MemberId } from "@/db/ids";
import { items, lists, members } from "@/db/schema";
import { LIST_ORDER } from "@/lists/order";
import type { EditableList } from "./can-edit-list";
import type { ItemInput } from "./input";

// Wishes on any database handle (the app's, or a test's). Callers decide who may edit a list
// (`canEditList`) before calling a write; every write is pinned to that list by id, so it cannot
// reach an item on another list. Nothing here reads claims: the owner's editor never shows them.

/** A wish as its owner edits it. */
export type EditorItem = {
  id: ItemId;
  title: string;
  /** The product link, or null for a wish with none (#90). */
  url: string | null;
  priceCents: number | null;
  note: string | null;
  imageUrl: string | null;
  /** A top wish: shown first, with a tag the family sees. */
  priority: boolean;
};

const editorColumns = {
  id: items.id,
  title: items.title,
  url: items.url,
  priceCents: items.priceCents,
  note: items.note,
  imageUrl: items.imageUrl,
  priority: items.priority,
};

const listColumns = {
  id: lists.id,
  memberId: lists.memberId,
  ownerKind: members.kind,
  familyId: lists.familyId,
};

/** The member's own list (every member has exactly one), or null if they have none. */
export async function listOfMember(db: Db, memberId: MemberId): Promise<EditableList | null> {
  const [list] = await db
    .select(listColumns)
    .from(lists)
    .innerJoin(members, eq(members.id, lists.memberId))
    .where(eq(lists.memberId, memberId));
  return list ?? null;
}

/** The list an item is on, or null for an unknown item. */
export async function listOfItem(db: Db, itemId: ItemId): Promise<EditableList | null> {
  const [list] = await db
    .select(listColumns)
    .from(items)
    .innerJoin(lists, eq(lists.id, items.listId))
    .innerJoin(members, eq(members.id, lists.memberId))
    .where(eq(items.id, itemId));
  return list ?? null;
}

/** The list's wishes in list order: top wishes first, then oldest first. */
export function itemsOnList(db: Db, list: EditableList): Promise<EditorItem[]> {
  return db
    .select(editorColumns)
    .from(items)
    .where(eq(items.listId, list.id))
    .orderBy(...LIST_ORDER);
}

export async function addItem(db: Db, list: EditableList, input: ItemInput): Promise<EditorItem> {
  const [item] = await db
    .insert(items)
    .values({
      listId: list.id,
      ownerMemberId: list.memberId,
      familyId: list.familyId,
      title: input.title,
      url: input.url,
      priceCents: input.priceCents,
      note: input.note,
      imageUrl: input.imageUrl,
      priority: input.priority,
    })
    .returning(editorColumns);
  return item;
}

/** Replaces the wish's fields. False when no such item is on `list`. */
export async function updateItem(
  db: Db,
  list: EditableList,
  itemId: ItemId,
  input: ItemInput,
): Promise<boolean> {
  const updated = await db
    .update(items)
    .set({
      title: input.title,
      url: input.url,
      priceCents: input.priceCents,
      note: input.note,
      imageUrl: input.imageUrl,
      priority: input.priority,
    })
    .where(and(eq(items.id, itemId), eq(items.listId, list.id)))
    .returning({ id: items.id });
  return updated.length === 1;
}

/** Removes the wish (its claim goes with it). False when no such item is on `list`. */
export async function deleteItem(db: Db, list: EditableList, itemId: ItemId): Promise<boolean> {
  const deleted = await db
    .delete(items)
    .where(and(eq(items.id, itemId), eq(items.listId, list.id)))
    .returning({ id: items.id });
  return deleted.length === 1;
}
