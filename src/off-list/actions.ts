"use server";

import { notFound } from "next/navigation";
import { getCurrentMember, type AdultMember } from "@/auth/current";
import { getDb } from "@/db";
import type { MemberId, OffListGiftId } from "@/db/ids";
import { getMyFamily } from "@/family/queries";
import { memberIdInput } from "@/kids/input";
import { refreshTabs } from "@/perf/tabCache";
import {
  offListFieldErrors,
  offListFormValues,
  offListGiftIdInput,
  offListInput,
  type OffListFieldErrors,
  type OffListFormValues,
} from "./input";
import {
  addOffListGift,
  canGiveTo,
  deleteOffListGift,
  isGiverOf,
  updateOffListGift,
} from "./store";

// Server actions for gifts bought off someone's list (DER-90). Each is a public POST endpoint: the
// actor comes from the session, and the ids from the client only name the recipient or the gift.
// Anything the caller can't act on is a 404 before any word about their input: a recipient asking
// about a gift on their own list gets the same 404 as for one that doesn't exist. A response never
// carries a gift; a change re-renders the caller's own page, which reads gifts only through
// offListGiftsVisibleTo.

export type OffListFormState =
  | { status: "idle" }
  | { status: "invalid"; errors: OffListFieldErrors; values: OffListFormValues }
  | { status: "saved" };

/** Records a gift for `recipientId` (no `giftId`), or edits the caller's gift `giftId`. */
export async function saveOffListGift(
  _previous: OffListFormState,
  formData: FormData,
): Promise<OffListFormState> {
  const actor = await signedInAdult();
  const db = await getDb();
  const giftId = await giftOf(formData);
  const recipient = giftId ? null : await recipientOf(formData);
  if (giftId ? !(await isGiverOf(db, actor, giftId)) : !(await canGiveTo(db, actor, recipient!))) {
    notFound();
  }

  const values = offListFormValues(formData);
  const input = offListInput.safeParse(values);
  if (!input.success) {
    return { status: "invalid", errors: offListFieldErrors(input.error), values };
  }

  const saved = giftId
    ? await updateOffListGift(db, actor, giftId, input.data)
    : await addOffListGift(db, actor, recipient!, input.data);
  if (!saved) notFound();
  refreshTabs();
  return { status: "saved" };
}

/** Deletes the caller's gift `giftId`. */
export async function removeOffListGift(formData: FormData): Promise<void> {
  const actor = await signedInAdult();
  const giftId = await giftOf(formData);
  if (!giftId || !(await deleteOffListGift(await getDb(), actor, giftId))) notFound();
  refreshTabs();
}

async function giftOf(formData: FormData): Promise<OffListGiftId | null> {
  const raw = formData.get("giftId");
  if (raw === null || raw === "") return null;
  const id = offListGiftIdInput.safeParse(raw);
  if (!id.success) notFound();
  return id.data;
}

async function recipientOf(formData: FormData): Promise<MemberId> {
  const id = memberIdInput.safeParse(formData.get("recipientId"));
  if (!id.success) notFound();
  return id.data;
}

/** The signed-in adult, or a 404 for anyone signed out or not (any more) in a family. */
async function signedInAdult(): Promise<AdultMember> {
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  if (me?.kind !== "adult") notFound();
  return { id: me.id, familyId: me.familyId, kind: "adult" };
}
