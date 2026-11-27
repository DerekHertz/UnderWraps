"use server";

import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/auth/current";
import { isTestAuthEnabled, processAuthEnv } from "@/auth/test-mode";
import { getDb } from "@/db";
import type { DraftId, MemberId } from "@/db/ids";
import type { ItemFormState } from "@/items/actions";
import {
  itemFieldErrors,
  itemFormValues,
  itemInput,
  type ItemFieldErrors,
  type ItemFormValues,
  type ItemInput,
} from "@/items/input";
import { addItem } from "@/items/store";
import { memberIdInput } from "@/kids/input";
import { extractLinks, PASTE_MAX } from "@/links/extract";
import { previewUrl } from "@/links/preview";
import { reserveImport } from "@/links/rate-limit";
import { previewOptions } from "@/links/test-fixture";
import { DRAFTS_MAX, LOOKUP_CHUNK } from "./limits";
import { requireImportList } from "./queries";
import {
  addDrafts,
  countDrafts,
  deleteDraft,
  fillDraft,
  linksOnList,
  lockListForImport,
  takeForLookup,
} from "./store";

// Bulk import (#59). Each action is a public POST endpoint: the actor comes from the session, the
// list from the database (their own, or the kid's the input names, if they manage that kid), and
// canEditList decides before anything is read or written. Nothing reaches the list's wishes until
// an editor approves a draft, through the same `itemInput` check as the single-wish editor.

/** The kid an input names (null: the actor's own list); anything that isn't a member id is a 404. */
function kidTarget(raw: unknown): MemberId | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const kidId = memberIdInput.safeParse(raw);
  if (!kidId.success) notFound();
  return kidId.data;
}

const draftIdInput = z.uuid().transform((id) => id.toLowerCase() as DraftId);

function draftTarget(raw: unknown): DraftId {
  const id = draftIdInput.safeParse(raw);
  if (!id.success) notFound();
  return id.data;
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
 * Turns the links in pasted `text` into drafts on the list: each different http(s) link, up to
 * IMPORT_MAX, that the list doesn't already have. The batch is charged to the import rate limit
 * whole, up front, or not at all (reserveImport), so once it is in, every draft gets its lookup.
 * One transaction, holding the list, so a refused batch leaves no trace and two imports to one
 * list can't overfill it.
 */
export async function importLinks(input: {
  kidId?: unknown;
  text?: unknown;
}): Promise<ImportResult> {
  const { list } = await requireImportList(kidTarget(input?.kidId));
  const user = (await getCurrentUser())!;
  const text = typeof input?.text === "string" ? input.text.slice(0, PASTE_MAX) : "";
  const found = extractLinks(text);
  if (found.links.length === 0) return { status: "empty", unusable: found.unusable };

  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<ImportResult> => {
    await lockListForImport(tx, list);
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
    const reservation = await reserveImport(tx, user.id, fresh.length);
    if (!reservation.ok) {
      return {
        status: "limited",
        left: reservation.left,
        retryInMinutes: reservation.retryInMinutes,
      };
    }
    await addDrafts(tx, list, fresh);
    return { status: "imported", added: fresh.length, ...counts };
  });
  if (result.status === "imported" && result.added > 0) refresh();
  return result;
}

const lookupIds = z.array(draftIdInput).min(1).max(LOOKUP_CHUNK);

/**
 * Looks up up to LOOKUP_CHUNK of the list's drafts that are still waiting, side by side, with the
 * same guarded fetcher and parser as single-link autofill (previewUrl). The import already paid
 * for them, so this charges nothing more; a draft that was already taken (by another tab, or an
 * earlier call) is skipped, never fetched twice.
 */
export async function lookUpDrafts(input: { kidId?: unknown; ids?: unknown }): Promise<void> {
  const { list } = await requireImportList(kidTarget(input?.kidId));
  const ids = lookupIds.safeParse(input?.ids);
  if (!ids.success) notFound();
  const db = await getDb();
  const taken = await takeForLookup(db, list, ids.data);
  const options = previewOptions(isTestAuthEnabled(processAuthEnv()));
  await Promise.all(
    taken.map(async ({ id, url }) => fillDraft(db, list, id, await previewUrl(url, options))),
  );
  refresh();
}

/**
 * Approve one draft: the form's fields (the single-wish editor's, note and "Top wish" included)
 * become a wish on the list, and the draft goes, in one transaction. Bad input comes back with a
 * message per field, and the draft stays. A draft that's already gone is a 404.
 */
export async function approveDraft(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const { list } = await requireImportList(kidTarget(formData.get("kidId")));
  const draftId = draftTarget(formData.get("draftId"));
  const values = itemFormValues(formData);
  const input = itemInput.safeParse(values);
  if (!input.success) return { status: "invalid", errors: itemFieldErrors(input.error), values };

  const approved = await (
    await getDb()
  ).transaction(async (tx) => {
    if (!(await deleteDraft(tx, list, draftId))) return false;
    await addItem(tx, list, input.data);
    return true;
  });
  if (!approved) notFound();
  refresh();
  return { status: "saved" };
}

/** Discard a draft: it goes, and nothing is added. */
export async function discardDraft(input: { kidId?: unknown; draftId?: unknown }): Promise<void> {
  const { list } = await requireImportList(kidTarget(input?.kidId));
  const draftId = draftTarget(input?.draftId);
  if (!(await deleteDraft(await getDb(), list, draftId))) notFound();
  refresh();
}

const fieldText = z.string().max(5_000);
const approveAllInput = z
  .array(
    z.object({
      draftId: draftIdInput,
      values: z.object({
        title: fieldText,
        url: fieldText,
        price: fieldText,
        note: fieldText,
        image: fieldText,
        priority: z.boolean(),
      }),
    }),
  )
  .min(1)
  .max(DRAFTS_MAX);

export type ApproveAllResult = {
  approved: number;
  /** Drafts that stay, keyed by id, with what was wrong and what was sent. */
  invalid: Record<string, { errors: ItemFieldErrors; values: ItemFormValues }>;
};

/**
 * "Approve all remaining": each draft with the values on screen, through `itemInput`. Every valid
 * draft becomes a wish in one transaction; invalid ones stay as drafts, with their messages. A
 * draft that's no longer there (approved or discarded elsewhere) is skipped, never saved twice.
 */
export async function approveAllDrafts(input: {
  kidId?: unknown;
  drafts?: unknown;
}): Promise<ApproveAllResult> {
  const { list } = await requireImportList(kidTarget(input?.kidId));
  const drafts = approveAllInput.safeParse(input?.drafts);
  if (!drafts.success) notFound();

  const invalid: ApproveAllResult["invalid"] = {};
  const valid: { draftId: DraftId; input: ItemInput }[] = [];
  for (const { draftId, values } of drafts.data) {
    const parsed = itemInput.safeParse(values);
    if (parsed.success) valid.push({ draftId, input: parsed.data });
    else invalid[draftId] = { errors: itemFieldErrors(parsed.error), values };
  }
  const approved = await (
    await getDb()
  ).transaction(async (tx) => {
    let n = 0;
    for (const { draftId, input: wish } of valid) {
      if (!(await deleteDraft(tx, list, draftId))) continue;
      await addItem(tx, list, wish);
      n++;
    }
    return n;
  });
  refresh();
  return { approved, invalid };
}
