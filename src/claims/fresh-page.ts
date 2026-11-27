// Test only: the store's claim writes as a page drawn just now would send them, naming whatever
// claim the item has at the moment of the call (none: a claim id that names nothing). Tests of a
// page left open while the claim changed call ./store with the SeenClaim they captured before.
import { eq } from "drizzle-orm";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { ClaimId, ItemId } from "@/db/ids";
import { claims } from "@/db/schema";
import * as store from "./store";

export { claimItem } from "./store";

/** The claim on `itemId` right now, as a page drawn now would name it. */
export async function seenNow(db: Db, itemId: ItemId): Promise<store.SeenClaim> {
  const [claim] = await db.select({ id: claims.id }).from(claims).where(eq(claims.itemId, itemId));
  return { itemId, claimId: claim?.id ?? (crypto.randomUUID() as ClaimId) };
}

export async function unclaimItem(
  db: Db,
  actor: AdultMember,
  itemId: ItemId,
  options?: { confirmed?: boolean },
) {
  return store.unclaimItem(db, actor, await seenNow(db, itemId), options);
}

export async function setBought(db: Db, actor: AdultMember, itemId: ItemId, bought: boolean) {
  return store.setBought(db, actor, await seenNow(db, itemId), bought);
}

export async function setChipIn(db: Db, actor: AdultMember, itemId: ItemId, open: boolean) {
  return store.setChipIn(db, actor, await seenNow(db, itemId), open);
}

export async function chipIn(db: Db, actor: AdultMember, itemId: ItemId) {
  return store.chipIn(db, actor, await seenNow(db, itemId));
}

export async function leaveChipIn(db: Db, actor: AdultMember, itemId: ItemId) {
  return store.leaveChipIn(db, actor, await seenNow(db, itemId));
}
