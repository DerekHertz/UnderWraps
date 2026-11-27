import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { DraftId } from "@/db/ids";
import { families, items, lists, wishDrafts, type DraftLookup } from "@/db/schema";
import { canEditList, type EditableList } from "@/items/can-edit-list";
import type { ItemInput } from "@/items/input";
import { addItem } from "@/items/store";
import type { ExtractedLinks } from "@/links/extract";
import type { LinkPreview } from "@/links/parse";
import { reserveImport } from "@/links/rate-limit";
import { DRAFTS_MAX } from "./limits";

// Imported wishes waiting for approval (#59), on any database handle. As with src/items/store.ts,
// callers decide who may edit the list (canEditList) first, and every query is pinned to that
// list by id, so it can never reach another list's drafts.

/** A draft as its list's editor reviews it. */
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

/** The list's drafts in the order their links were pasted. */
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
 * Runs `write` in one transaction that holds `editor`'s right to edit `list` until it commits, and
 * returns its result. Null, with nothing written, when they may not edit it by the time the locks
 * are held: the kid was removed, or the editor's link to the kid went. Every draft write goes
 * through here: an import, an approval, a discard, and both halves of a lookup (taking the drafts,
 * then storing what was found; the page fetches between them hold no lock).
 *
 * Locks, in this order:
 * 1. The family row, FOR SHARE: membership changes (removing a kid, src/kids/store.ts) take it FOR
 *    NO KEY UPDATE first, so they wait for the write, or the write waits for them and then sees
 *    what they changed. It is the one point a family's writes serialize on (#50); this switches to
 *    #58's shared helper when that lands.
 * 2. canEditList, again, on `tx` under that lock: a check made before the transaction can't
 *    outlive a removal that committed in between.
 * 3. The list row, FOR NO KEY UPDATE: imports and approvals to one list run one at a time (the
 *    DRAFTS_MAX check, duplicate links), and a list deleted while the write waited is found gone.
 *    Item inserts only KEY SHARE it.
 */
export function withDraftWrite<T>(
  db: Db,
  editor: AdultMember,
  list: EditableList,
  write: (tx: Db) => Promise<T>,
): Promise<T | null> {
  return db.transaction(async (tx) => {
    const [family] = await tx
      .select({ id: families.id })
      .from(families)
      .where(eq(families.id, list.familyId))
      .for("share");
    if (!family || !(await canEditList(tx, editor, list))) return null;
    const [held] = await tx
      .select({ id: lists.id })
      .from(lists)
      .where(and(eq(lists.id, list.id), eq(lists.memberId, list.memberId)))
      .for("no key update");
    if (!held) return null;
    return write(tx);
  });
}

/** Which of `urls` the list already has, as a wish or a draft. */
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
  return new Set([...wishes, ...drafts].map((row) => row.url));
}

/** New link-only drafts, waiting to be looked up, in the order given. */
export async function addDrafts(db: Db, list: EditableList, urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  await db.insert(wishDrafts).values(urls.map((url) => ({ listId: list.id, url })));
}

/**
 * Takes the drafts among `ids` that are still waiting for a lookup, and marks them looked up
 * ("nothing" found, until fillDraft says otherwise) in the same statement. Whoever takes a draft is
 * the only one who fetches its link, so each link is fetched at most once. Run it, and fillDraft,
 * inside withDraftWrite. A lookup whose editor lost the list before it could store its results
 * leaves the drafts it took as "nothing".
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

/** What a lookup found, onto a draft it took. Nothing found leaves it as "nothing". */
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

/** Removes the draft, saying whether it was there: approved or discarded, it is gone either way. */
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
      /** New drafts, waiting to be looked up. */
      added: number;
      /** Links the list already has, as a wish or a draft. */
      already: number;
      repeats: number;
      overLimit: number;
      unusable: number;
    }
  /** No usable link in the text. */
  | { status: "empty"; unusable: number }
  /** The list can only take `room` more drafts (DRAFTS_MAX in all). Nothing was added. */
  | { status: "full"; room: number }
  /** The import limit has room for only `left` links now. Nothing was added or charged. */
  | { status: "limited"; left: number; retryInMinutes: number };

/**
 * Queues `found.links` on the list as drafts waiting for a lookup: each one the list doesn't
 * already have (as a wish or a draft), as long as they all fit under DRAFTS_MAX and the whole
 * batch fits in `userId`'s import rate limit, which is charged for it here (reserveImport). One
 * transaction (withDraftWrite), holding the list: a refused batch leaves no trace, and two
 * imports to one list can neither overfill it nor queue the same link twice. Null, with nothing
 * charged or added, when the list or `editor`'s right to edit it went while the import waited.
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
 * Approves drafts: each one still on the list becomes a wish with its reviewed `input`, and goes,
 * all in one withDraftWrite transaction, so a kid's removal either waits for it or makes it a
 * no-op. A draft that's already gone (approved or discarded elsewhere) is skipped, never saved
 * twice. Returns how many were approved, or null, with nothing written, when the list or
 * `editor`'s right to edit it is gone.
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
