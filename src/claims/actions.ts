"use server";

import { refresh } from "next/cache";
import { getCurrentMember, type AdultMember } from "@/auth/current";
import { getDb } from "@/db";
import { getMyFamily } from "@/family/queries";
import { itemIdInput } from "@/items/input";
import * as store from "./store";
import type { ClaimResult, UnclaimResult } from "./store";

// Claim server actions. Each is a public POST endpoint: the actor comes from the session and the
// item id from the client only names the item (./store.ts decides). The response is the result
// below plus, when something changed or the caller's page was out of date, the caller's own
// re-rendered page, which goes through getListView and redactForViewer like any other render.

/** `itemId` for the signed-in member: "I'll get this". */
export async function claimItem(itemId: string): Promise<ClaimResult> {
  const target = await resolve(itemId);
  if (!target) return { ok: false, reason: "not_found" };
  const result = await store.claimItem(await getDb(), target.actor, target.itemId);
  // Lost the race: the re-render shows who got there first.
  if (result.ok || result.reason === "already_claimed") refresh();
  return result;
}

/** Take back the signed-in member's own claim on `itemId`. */
export async function unclaimItem(itemId: string): Promise<UnclaimResult> {
  const target = await resolve(itemId);
  if (!target) return { ok: false, reason: "not_found" };
  const result = await store.unclaimItem(await getDb(), target.actor, target.itemId);
  // Not (or no longer) theirs, say from a stale tab: the re-render shows where the claim stands.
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
