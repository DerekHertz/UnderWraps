import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { DraftId } from "@/db/ids";
import { items, lists, wishDrafts, type DraftLookup } from "@/db/schema";
import { withEditableList, type EditableList } from "@/items/can-edit-list";
import type { ItemInput } from "@/items/input";
import { addItem } from "@/items/store";
import type { ExtractedLinks } from "@/links/extract";
import type { LinkPreview } from "@/links/parse";
import { reserveImport } from "@/links/rate-limit";
import { DRAFTS_MAX } from "./limits";

// Callers check canEditList first; every query is pinned to that list by id, so it can never reach
// another list's drafts.

export type Draft = {
  id: DraftId;
  url: string;
  title: string | null;
  priceCents: number | null;
  imageUrl: string | null;
  lookup: DraftLookup;
};

const draftColumns = {
  id: wishDrafts.id,
  url: wishDrafts.url,
  title: wishDrafts.title,
  priceCents: wishDrafts.priceCents,
  imageUrl: wishDrafts.imageUrl,
  lookup: wishDrafts.lookup,
};

export function draftsOnList(db: Db, list: EditableList): Promise<Draft[]> {
  return db
    .select(draftColumns)
    .from(wishDrafts)
    .where(eq(wishDrafts.listId, list.id))
    .orderBy(asc(wishDrafts.seq));
}

export async function countDrafts(db: Db, list: EditableList): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(wishDrafts)
    .where(eq(wishDrafts.listId, list.id));
  return row.n;
}

/**
 * Every draft write goes through here, after the family row (src/family/lock.ts). Null, with
 * nothing written, when `editor` may no longer edit `list` once the locks are held.
 * FOR NO KEY UPDATE on the list row serializes imports and approvals to one list; wish inserts'
 * FK checks only take KEY SHARE, so they don't wait on it.
 */
export function withDraftWrite<T>(
  db: Db,
  editor: AdultMember,
  list: EditableList,
  write: (tx: Db) => Promise<T>,
): Promise<T | null> {
  return withEditableList(db, editor, { memberId: list.memberId }, async (tx, current) => {
    if (current.id !== list.id) return null;
    await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, list.id)).for("no key update");
    return write(tx);
  });
}

export async function linksOnList(
  db: Db,
  list: EditableList,
  urls: string[],
): Promise<Set<string>> {
  if (urls.length === 0) return new Set();
  const [wishes, drafts] = await Promise.all([
    db
      .select({ url: items.url })
      .from(items)
      .where(and(eq(items.listId, list.id), inArray(items.url, urls))),
    db
      .select({ url: wishDrafts.url })
      .from(wishDrafts)
      .where(and(eq(wishDrafts.listId, list.id), inArray(wishDrafts.url, urls))),
  ]);
  return new Set([...wishes, ...drafts].flatMap((row) => (row.url === null ? [] : [row.url])));
}

export async function addDrafts(db: Db, list: EditableList, urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  await db.insert(wishDrafts).values(
    urls.map((url) => ({
      listId: list.id,
      ownerMemberId: list.memberId,
      familyId: list.familyId,
      url,
    })),
  );
}

/**
 * Claims the still-pending drafts among `ids` atomically, so each link is fetched at most once.
 * Run it, and fillDraft, inside withDraftWrite; fetch the pages between the two, with no lock held.
 */
export function takeForLookup(
  db: Db,
  list: EditableList,
  ids: DraftId[],
): Promise<{ id: DraftId; url: string }[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return db
    .update(wishDrafts)
    .set({ lookup: "nothing" })
    .where(
      and(
        eq(wishDrafts.listId, list.id),
        inArray(wishDrafts.id, ids),
        eq(wishDrafts.lookup, "pending"),
      ),
    )
    .returning({ id: wishDrafts.id, url: wishDrafts.url });
}

export async function fillDraft(
  db: Db,
  list: EditableList,
  id: DraftId,
  preview: LinkPreview,
): Promise<void> {
  const found = {
    title: preview.title ?? null,
    priceCents: preview.priceCents ?? null,
    imageUrl: preview.imageUrl ?? null,
  };
  if (found.title === null && found.priceCents === null && found.imageUrl === null) return;
  await db
    .update(wishDrafts)
    .set({ ...found, lookup: "filled" })
    .where(and(eq(wishDrafts.id, id), eq(wishDrafts.listId, list.id)));
}

export async function deleteDraft(db: Db, list: EditableList, id: DraftId): Promise<boolean> {
  const deleted = await db
    .delete(wishDrafts)
    .where(and(eq(wishDrafts.id, id), eq(wishDrafts.listId, list.id)))
    .returning({ id: wishDrafts.id });
  return deleted.length === 1;
}

export type ImportResult =
  | {
      status: "imported";
      added: number;
      already: number;
      repeats: number;
      overLimit: number;
      unusable: number;
    }
  | { status: "empty"; unusable: number }
  /** Nothing was added. */
  | { status: "full"; room: number }
  /** Nothing was added or charged. */
  | { status: "limited"; left: number; retryInMinutes: number };

/**
 * All or nothing: a refused batch leaves no trace, and two imports to one list can neither overfill
 * it nor queue the same link twice. Null, with nothing charged or added, when `editor` lost the
 * list.
 */
export function queueImport(
  db: Db,
  editor: AdultMember,
  list: EditableList,
  userId: string,
  found: ExtractedLinks,
): Promise<ImportResult | null> {
  return withDraftWrite(db, editor, list, async (tx): Promise<ImportResult> => {
    const onList = await linksOnList(tx, list, found.links);
    const fresh = found.links.filter((url) => !onList.has(url));
    const counts = {
      already: onList.size,
      repeats: found.repeats,
      overLimit: found.overLimit,
      unusable: found.unusable,
    };
    if (fresh.length === 0) return { status: "imported", added: 0, ...counts };
    const room = DRAFTS_MAX - (await countDrafts(tx, list));
    if (fresh.length > room) return { status: "full", room: Math.max(0, room) };
    const reservation = await reserveImport(tx, userId, fresh.length);
    if (!reservation.ok) {
      const { left, retryInMinutes } = reservation;
      return { status: "limited", left, retryInMinutes };
    }
    await addDrafts(tx, list, fresh);
    return { status: "imported", added: fresh.length, ...counts };
  });
}

/**
 * A draft already gone is skipped, never saved twice. Returns how many were approved, or null,
 * with nothing written, when `editor` lost the list.
 */
export function approveDrafts(
  db: Db,
  editor: AdultMember,
  list: EditableList,
  approved: { draftId: DraftId; input: ItemInput }[],
): Promise<number | null> {
  return withDraftWrite(db, editor, list, async (tx) => {
    let n = 0;
    for (const { draftId, input } of approved) {
      if (!(await deleteDraft(tx, list, draftId))) continue;
      await addItem(tx, list, input);
      n++;
    }
    return n;
  });
}
