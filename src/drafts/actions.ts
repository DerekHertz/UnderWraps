"use server";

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
  draftItemInput,
  type ItemFieldErrors,
  type ItemFormValues,
  type ItemInput,
} from "@/items/input";
import { memberIdInput } from "@/kids/input";
import { extractLinks, PASTE_MAX } from "@/links/extract";
import { previewUrl } from "@/links/preview";
import { previewOptions } from "@/links/test-fixture";
import { refreshTabs } from "@/perf/tabCache";
import { DRAFTS_MAX, LOOKUP_CHUNK } from "./limits";

export type { ImportResult };
import { requireImportList } from "./queries";
import {
  approveDrafts,
  deleteDraft,
  fillDraft,
  queueImport,
  takeForLookup,
  withDraftWrite,
  type ImportResult,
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

/**
 * Turns the links in pasted `text` into drafts on the list (queueImport): each different http(s)
 * link, up to IMPORT_MAX, that the list doesn't already have, charged whole to the import rate
 * limit, so once a batch is in, every draft in it gets its lookup.
 */
export async function importLinks(input: {
  kidId?: unknown;
  text?: unknown;
}): Promise<ImportResult> {
  const { editor, list } = await requireImportList(kidTarget(input?.kidId));
  const user = (await getCurrentUser())!;
  const text = typeof input?.text === "string" ? input.text.slice(0, PASTE_MAX) : "";
  const found = extractLinks(text);
  if (found.links.length === 0) return { status: "empty", unusable: found.unusable };

  const result = await queueImport(await getDb(), editor, list, user.id, found);
  // The list (or the right to edit it) went while the import waited for it.
  if (!result) notFound();
  if (result.status === "imported" && result.added > 0) refreshTabs();
  return result;
}

const lookupIds = z.array(draftIdInput).min(1).max(LOOKUP_CHUNK);

/**
 * Looks up up to LOOKUP_CHUNK of the list's drafts that are still waiting, side by side, with the
 * same guarded fetcher and parser as single-link autofill (previewUrl). The import already paid
 * for them, so this charges nothing more; a draft that was already taken (by another tab, or an
 * earlier call) is skipped, never fetched twice.
 *
 * Two short withDraftWrite transactions, with the page fetches between them and no lock held, so a
 * change to the family never waits on the network: one takes the drafts, the other stores what was
 * found. If the editor can no longer edit the list by then, nothing is stored, and it's a 404.
 */
export async function lookUpDrafts(input: { kidId?: unknown; ids?: unknown }): Promise<void> {
  const { editor, list } = await requireImportList(kidTarget(input?.kidId));
  const ids = lookupIds.safeParse(input?.ids);
  if (!ids.success) notFound();
  const db = await getDb();
  const taken = await withDraftWrite(db, editor, list, (tx) => takeForLookup(tx, list, ids.data));
  if (!taken) notFound();
  if (taken.length > 0) {
    const options = previewOptions(isTestAuthEnabled(processAuthEnv()));
    const found = await Promise.all(
      taken.map(async ({ id, url }) => ({ id, preview: await previewUrl(url, options) })),
    );
    const stored = await withDraftWrite(db, editor, list, async (tx) => {
      for (const { id, preview } of found) await fillDraft(tx, list, id, preview);
      return true;
    });
    if (!stored) notFound();
  }
  refreshTabs();
}

/**
 * Approve one draft: the form's fields (the single-wish editor's, note and "Top wish" included)
 * become a wish on the list, and the draft goes, in one transaction (approveDrafts). Bad input comes
 * back with a message per field, and the draft stays. A draft that's already gone, or a list the
 * editor can no longer edit, is a 404.
 */
export async function approveDraft(
  _previous: ItemFormState,
  formData: FormData,
): Promise<ItemFormState> {
  const { editor, list } = await requireImportList(kidTarget(formData.get("kidId")));
  const draftId = draftTarget(formData.get("draftId"));
  const values = itemFormValues(formData);
  const input = draftItemInput.safeParse(values);
  if (!input.success) return { status: "invalid", errors: itemFieldErrors(input.error), values };

  const approved = await approveDrafts(await getDb(), editor, list, [
    { draftId, input: input.data },
  ]);
  if (approved !== 1) notFound();
  refreshTabs();
  return { status: "saved" };
}

/** Discard a draft: it goes, and nothing is added. */
export async function discardDraft(input: { kidId?: unknown; draftId?: unknown }): Promise<void> {
  const { editor, list } = await requireImportList(kidTarget(input?.kidId));
  const draftId = draftTarget(input?.draftId);
  const discarded = await withDraftWrite(await getDb(), editor, list, (tx) =>
    deleteDraft(tx, list, draftId),
  );
  if (!discarded) notFound();
  refreshTabs();
}

// Only the shape is checked here. Each draft's values go through `itemInput` on their own, so one
// field that's too long (a pasted tracking link, say) keeps that draft back with its message and
// never stops the rest. The request body limit bounds the strings.
const fieldText = z.string();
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
 * draft becomes a wish in one transaction (approveDrafts); invalid ones stay as drafts, with their
 * messages. A draft that's no longer there (approved or discarded elsewhere) is skipped, never
 * saved twice. A list the editor can no longer edit is a 404.
 */
export async function approveAllDrafts(input: {
  kidId?: unknown;
  drafts?: unknown;
}): Promise<ApproveAllResult> {
  const { editor, list } = await requireImportList(kidTarget(input?.kidId));
  const drafts = approveAllInput.safeParse(input?.drafts);
  if (!drafts.success) notFound();

  const invalid: ApproveAllResult["invalid"] = {};
  const valid: { draftId: DraftId; input: ItemInput }[] = [];
  for (const { draftId, values } of drafts.data) {
    const parsed = draftItemInput.safeParse(values);
    if (parsed.success) valid.push({ draftId, input: parsed.data });
    else invalid[draftId] = { errors: itemFieldErrors(parsed.error), values };
  }
  const approved = await approveDrafts(await getDb(), editor, list, valid);
  if (approved === null) notFound();
  refreshTabs();
  return { approved, invalid };
}
