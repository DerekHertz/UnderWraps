import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { items, kidManagers, lists, members } from "@/db/schema";
import { isTestAuthEnabled } from "@/auth/test-mode";
import type { Viewer } from "./listView";

// Test mode only (e2e): put wishes on the signed-in member's list, and add kids they manage, before
// the list editor (#7) and kid profiles (#6) exist. Served only when isTestAuthEnabled
// (./testSeedAction.ts).

/** Whether the seed page and action exist: exactly when test sign-in does. */
export function isSeedEnabled(): boolean {
  return isTestAuthEnabled({
    NODE_ENV: process.env.NODE_ENV,
    AUTH_TEST_MODE: process.env.AUTH_TEST_MODE,
  });
}

const itemInput = z.object({
  title: z.string(),
  url: z.string(),
  priceCents: z.number().int().nullable().default(null),
  note: z.string().nullable().default(null),
});

export const seedInput = z.object({
  items: z.array(itemInput).default([]),
  kids: z.array(z.object({ name: z.string(), items: z.array(itemInput).default([]) })).default([]),
});

export type SeedInput = z.infer<typeof seedInput>;

/** Adds `input.items` to the member's list and creates each kid (managed by them) with a list. */
export function seedList(db: Db, member: Viewer, input: SeedInput) {
  return db.transaction(async (tx) => {
    const add = async (ownerMemberId: Viewer["id"], wishes: SeedInput["items"]) => {
      const [list] = await tx.select().from(lists).where(eq(lists.memberId, ownerMemberId));
      if (wishes.length === 0) return;
      await tx.insert(items).values(
        // One timestamp per wish, so they list in the order given (now() is per transaction).
        wishes.map((w, i) => ({
          ...w,
          listId: list.id,
          ownerMemberId,
          familyId: member.familyId,
          createdAt: new Date(Date.now() + i),
        })),
      );
    };
    await add(member.id, input.items);
    const kidIds = [];
    for (const kid of input.kids) {
      const [row] = await tx
        .insert(members)
        .values({ familyId: member.familyId, kind: "kid", displayName: kid.name })
        .returning({ id: members.id });
      await tx
        .insert(kidManagers)
        .values({ familyId: member.familyId, kidMemberId: row.id, managerMemberId: member.id });
      await tx.insert(lists).values({ memberId: row.id, familyId: member.familyId });
      await add(row.id, kid.items);
      kidIds.push(row.id);
    }
    return { kidIds };
  });
}
