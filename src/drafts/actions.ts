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

// Public POST endpoints: requireImportList checks canEditList before any draft is read or written,
// and nothing reaches the list's wishes until an editor approves a draft through `draftItemInput`.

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
 * Drafts each distinct link in `text` the list lacks, up to IMPORT_MAX, charging the whole batch to
 * the import rate limit.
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
  if (!result) notFound();
  if (result.status === "imported" && result.added > 0) refreshTabs();
  return result;
}

const lookupIds = z.array(draftIdInput).min(1).max(LOOKUP_CHUNK);

/**
 * Charges nothing: the import paid. A draft already taken elsewhere is never fetched twice. The
 * pages load between two withDraftWrite transactions, so no lock is held on the network. A lost
 * list is a 404. By the second transaction the first has committed its "pending" to "nothing"
 * update; the second writes nothing if the editor can no longer edit the list.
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
 * Bad input comes back with a message per field, and the draft stays. A draft that's already gone,
 * or a list the editor can no longer edit, is a 404.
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

export async function discardDraft(input: { kidId?: unknown; draftId?: unknown }): Promise<void> {
  const { editor, list } = await requireImportList(kidTarget(input?.kidId));
  const draftId = draftTarget(input?.draftId);
  const discarded = await withDraftWrite(await getDb(), editor, list, (tx) =>
    deleteDraft(tx, list, draftId),
  );
  if (!discarded) notFound();
  refreshTabs();
}

// Shape only, and a batch that fails it is a 404. Each draft then goes through `draftItemInput` on
// its own, so one bad field holds back only that draft. The server action body limit bounds these.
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
  invalid: Record<string, { errors: ItemFieldErrors; values: ItemFormValues }>;
};

/**
 * Every valid draft becomes a wish in one transaction; invalid ones stay as drafts, with their
 * messages. A draft already gone is skipped, never saved twice. A list the editor can no longer
 * edit is a 404.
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
