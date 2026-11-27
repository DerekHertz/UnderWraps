"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentMember, type AdultMember } from "@/auth/current";
import { getDb, type Db } from "@/db";
import type { ItemId } from "@/db/ids";
import { getMyFamily } from "@/family/queries";
import { itemIdInput } from "@/items/input";
import * as store from "./store";
import type {
  ChipInResult,
  ClaimResult,
  LeaveChipInResult,
  OrganizerResult,
  UnclaimResult,
} from "./store";

// Claim server actions. Each is a public POST endpoint: the actor comes from the session and the
// item id from the client only names the item (./store.ts decides). The response is the result
// below plus, when something changed or the caller's page was out of date, the caller's own
// re-rendered page, which goes through getListView and redactForViewer (or, on /shopping, the
// caller's own shopping list) like any other render. A refusal about the caller's own wish
// ("own_item") never refreshes, so the owner's response carries nothing but that word.

const flag = z.boolean();

/** `itemId` for the signed-in member: "I'll get this". */
export async function claimItem(itemId: string): Promise<ClaimResult> {
  const target = await resolve(itemId);
  if (!target) return { ok: false, reason: "not_found" };
  const result = await store.claimItem(await getDb(), target.actor, target.itemId);
  // Lost the race: the re-render shows who got there first.
  if (result.ok || result.reason === "already_claimed") refresh();
  return result;
}

/**
 * Take back the signed-in member's own claim on `itemId`. A bought or group gift answers "confirm"
 * until it is sent again with `confirmed`.
 */
export async function unclaimItem(itemId: string, confirmed?: unknown): Promise<UnclaimResult> {
  const target = await resolve(itemId);
  const sure = flag.optional().safeParse(confirmed);
  if (!target || !sure.success) return { ok: false, reason: "not_found" };
  const result = await store.unclaimItem(await getDb(), target.actor, target.itemId, {
    confirmed: sure.data ?? false,
  });
  // Not (or no longer) theirs, say from a stale tab: the re-render shows where the claim stands.
  // "confirm" refreshes too, so the buttons catch up with whatever made it ask.
  if (result.ok || result.reason === "not_claimer" || result.reason === "confirm") refresh();
  return result;
}

/** The organizer marks `itemId` bought (`bought` true) or not bought. */
export async function setBought(itemId: string, bought: unknown): Promise<OrganizerResult> {
  return organizer(itemId, bought, store.setBought);
}

/** The organizer opens `itemId` to chip-in (`open` true) or closes it. */
export async function setChipIn(itemId: string, open: unknown): Promise<OrganizerResult> {
  return organizer(itemId, open, store.setChipIn);
}

/** The signed-in member chips in on the group gift for `itemId`. */
export async function chipIn(itemId: string): Promise<ChipInResult> {
  const target = await resolve(itemId);
  if (!target) return { ok: false, reason: "not_found" };
  const result = await store.chipIn(await getDb(), target.actor, target.itemId);
  if (result.ok || (result.reason !== "own_item" && result.reason !== "not_found")) refresh();
  return result;
}

/** The signed-in member leaves the group gift for `itemId`. */
export async function leaveChipIn(itemId: string): Promise<LeaveChipInResult> {
  const target = await resolve(itemId);
  if (!target) return { ok: false, reason: "not_found" };
  const result = await store.leaveChipIn(await getDb(), target.actor, target.itemId);
  if (result.ok || (result.reason !== "own_item" && result.reason !== "not_found")) refresh();
  return result;
}

async function organizer(
  rawItemId: unknown,
  rawOn: unknown,
  change: (db: Db, actor: AdultMember, itemId: ItemId, on: boolean) => Promise<OrganizerResult>,
): Promise<OrganizerResult> {
  const target = await resolve(rawItemId);
  const on = flag.safeParse(rawOn);
  if (!target || !on.success) return { ok: false, reason: "not_found" };
  const result = await change(await getDb(), target.actor, target.itemId, on.data);
  if (result.ok || result.reason === "not_claimer") refresh();
  return result;
}

/** The signed-in adult and the item id they sent, or null when either is missing or malformed. */
async function resolve(rawItemId: unknown) {
  const itemId = itemIdInput.safeParse(rawItemId);
  if (!itemId.success) return null;
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  // Kids never sign in, so a signed-in member is an adult; the check keeps the type honest.
  if (me?.kind !== "adult") return null;
  const actor: AdultMember = { id: me.id, familyId: me.familyId, kind: "adult" };
  return { actor, itemId: itemId.data };
}
