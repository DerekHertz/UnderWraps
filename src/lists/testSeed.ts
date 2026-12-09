import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { items, kidManagers, lists, members } from "@/db/schema";
import { isTestAuthEnabled, processAuthEnv } from "@/auth/test-mode";
import { withFamilyWrite } from "@/family/lock";
import { kidNameInput } from "@/kids/input";
import type { Viewer } from "./listView";

export function isSeedEnabled(): boolean {
  return isTestAuthEnabled(processAuthEnv());
}

const itemInput = z.object({
  title: z.string(),
  url: z.string().nullable(),
  priceCents: z.number().int().nullable().default(null),
  note: z.string().nullable().default(null),
  imageUrl: z.string().nullable().default(null),
  priority: z.boolean().default(false),
});

export const seedInput = z.object({
  items: z.array(itemInput).default([]),
  kids: z
    .array(z.object({ name: kidNameInput, items: z.array(itemInput).default([]) }))
    .default([]),
});

export type SeedInput = z.infer<typeof seedInput>;

export async function seedList(db: Db, member: Viewer, input: SeedInput) {
  const seeded = await withFamilyWrite(db, member.familyId, "membership", async (tx) => {
    const add = async (ownerMemberId: Viewer["id"], wishes: SeedInput["items"]) => {
      const [list] = await tx.select().from(lists).where(eq(lists.memberId, ownerMemberId));
      if (wishes.length === 0) return;
      await tx
        .insert(items)
        .values(
          wishes.map((w) => ({ ...w, listId: list.id, ownerMemberId, familyId: member.familyId })),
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
  if (!seeded) throw new Error("The family is gone.");
  return seeded;
}
