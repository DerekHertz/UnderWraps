"use server";

import { notFound } from "next/navigation";
import { z } from "zod";
import { getCurrentMember, type AdultMember } from "@/auth/current";
import { getDb } from "@/db";
import type { ClaimId } from "@/db/ids";
import { getMyFamily } from "@/family/queries";
import { itemIdInput } from "@/items/input";
import { refreshTabs } from "@/perf/tabCache";
import * as store from "./store";
import type {
  ChipInResult,
  ClaimResult,
  LeaveChipInResult,
  OrganizerResult,
  SeenClaim,
  UnclaimResult,
} from "./store";

// Claim server actions. Each is a public POST endpoint: the actor comes from the session and the
// ids from the client only name the item and the claim the caller's page showed (./store.ts
// decides). The response is the result below plus, when something changed or the caller's page was
// out of date, the caller's own re-rendered page, which goes through getListView and
// redactForViewer (or, on /shopping, the caller's own shopping list) like any other render. A
// refusal about the caller's own wish ("own_item") never refreshes, so the owner's response carries
// nothing but that word.
//
// A 404 (notFound) answers anything the caller can no longer act on: a malformed id, a caller who
// isn't (or is no longer) in a family, an item that's gone, and a claim that's gone, was replaced,
// or on which the caller no longer holds the role (organizer, or contributor for a leave). So a
// Bought button left open from before an unclaim and a re-claim never marks the new claim.

const flag = z.boolean();
const claimIdInput = z.uuid().transform((id) => id as ClaimId);

/** A result once its "not_found" became the 404. */
type Answer<R> = R extends { reason: string }
  ? R & { reason: Exclude<R["reason"], "not_found"> }
  : R;

/** `itemId` for the signed-in member: "I'll get this". */
export async function claimItem(itemId: string): Promise<Answer<ClaimResult>> {
  const actor = await signedInAdult();
  const id = itemIdInput.safeParse(itemId);
  if (!id.success) notFound();
  const result = found(await store.claimItem(await getDb(), actor, id.data));
  // Lost the race: the re-render shows who got there first.
  if (result.ok || result.reason === "already_claimed") refreshTabs();
  return result;
}

/**
 * Take back the signed-in member's own claim `claimId` on `itemId`. A bought or group gift answers
 * "confirm" until it is sent again with `confirmed`.
 */
export async function unclaimItem(
  itemId: string,
  claimId: string,
  confirmed?: unknown,
): Promise<Answer<UnclaimResult>> {
  const { actor, seen } = await target(itemId, claimId);
  const sure = flag.optional().safeParse(confirmed);
  if (!sure.success) notFound();
  const result = found(
    await store.unclaimItem(await getDb(), actor, seen, { confirmed: sure.data ?? false }),
  );
  // "confirm" refreshes too, so the buttons catch up with whatever made it ask.
  if (result.ok || result.reason === "confirm") refreshTabs();
  return result;
}

/** The organizer marks claim `claimId` on `itemId` bought (`bought` true) or not bought. */
export async function setBought(
  itemId: string,
  claimId: string,
  bought: unknown,
): Promise<Answer<OrganizerResult>> {
  const { actor, seen } = await target(itemId, claimId);
  const on = flag.safeParse(bought);
  if (!on.success) notFound();
  return refreshed(await store.setBought(await getDb(), actor, seen, on.data));
}

/** The organizer opens claim `claimId` on `itemId` to chip-in (`open` true) or closes it. */
export async function setChipIn(
  itemId: string,
  claimId: string,
  open: unknown,
): Promise<Answer<OrganizerResult>> {
  const { actor, seen } = await target(itemId, claimId);
  const on = flag.safeParse(open);
  if (!on.success) notFound();
  return refreshed(await store.setChipIn(await getDb(), actor, seen, on.data));
}

/** The signed-in member chips in on the group gift `claimId` on `itemId`. */
export async function chipIn(itemId: string, claimId: string): Promise<Answer<ChipInResult>> {
  const { actor, seen } = await target(itemId, claimId);
  const result = found(await store.chipIn(await getDb(), actor, seen));
  // "not_open": closed since the page was drawn; the re-render shows it.
  if (result.ok || result.reason === "not_open") refreshTabs();
  return result;
}

/** The signed-in member leaves the group gift `claimId` on `itemId`. */
export async function leaveChipIn(
  itemId: string,
  claimId: string,
): Promise<Answer<LeaveChipInResult>> {
  const { actor, seen } = await target(itemId, claimId);
  return refreshed(await store.leaveChipIn(await getDb(), actor, seen));
}

/** Refreshes after a change; a refusal left (only "own_item") changes nothing and doesn't. */
function refreshed<R extends { ok: boolean }>(result: R): Answer<R> {
  const answer = found(result);
  if (answer.ok) refreshTabs();
  return answer;
}

/** "not_found" is a 404, never a 200 with a reason. */
function found<R extends { ok: boolean }>(result: R): Answer<R> {
  if (!result.ok && (result as { reason?: unknown }).reason === "not_found") notFound();
  return result as Answer<R>;
}

/** The signed-in adult and the claim their page showed; a 404 when any of it is missing. */
async function target(
  rawItemId: unknown,
  rawClaimId: unknown,
): Promise<{ actor: AdultMember; seen: SeenClaim }> {
  const actor = await signedInAdult();
  const itemId = itemIdInput.safeParse(rawItemId);
  const claimId = claimIdInput.safeParse(rawClaimId);
  if (!itemId.success || !claimId.success) notFound();
  return { actor, seen: { itemId: itemId.data, claimId: claimId.data } };
}

/** The signed-in adult, or a 404 for anyone signed out or not (any more) in a family. */
async function signedInAdult(): Promise<AdultMember> {
  const family = await getMyFamily();
  const me = family && (await getCurrentMember(family.id));
  // Kids never sign in, so a signed-in member is an adult; the check keeps the type honest.
  if (me?.kind !== "adult") notFound();
  return { id: me.id, familyId: me.familyId, kind: "adult" };
}
