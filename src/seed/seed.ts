import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import type { AdultMember } from "@/auth/current";
import type { FamilyId, MemberId } from "@/db/ids";
import { members, users } from "@/db/schema";
import { activeInviteToken, createFamilyWithOwner, joinByInvite } from "@/family/store";
import { claimItem } from "@/claims/store";
import { addItem, itemsOnList, listOfMember } from "@/items/store";
import { itemInput } from "@/items/input";
import { addKid, kidsManagedBy } from "@/kids/store";
import { kidNameInput } from "@/kids/input";
import {
  DEMO_ADULTS,
  DEMO_CLAIMS,
  DEMO_FAMILY_NAME,
  DEMO_KIDS,
  demoProductUrl,
  type DemoWish,
} from "./data";

// `pnpm db:seed`: the fictional Marigold family (./data.ts) built through the same store functions
// the app calls (family, kids, items, claims), so every database invariant and every zod rule
// applies to the demo data exactly as it does to a real family's. Re-running adds only what is
// missing; it never duplicates a row and never overwrites one.

export type SeedEnv = { NODE_ENV?: string; SEED_DEMO?: string };

export class SeedRefusedError extends Error {
  constructor() {
    super(
      "Refusing to seed demo data when NODE_ENV=production. If you mean to (a public demo " +
        "database), set SEED_DEMO=1 explicitly.",
    );
    this.name = "SeedRefusedError";
  }
}

/** Production gets demo data only on purpose: NODE_ENV=production needs SEED_DEMO=1. */
export function assertSeedAllowed(env: SeedEnv): void {
  if (env.NODE_ENV === "production" && env.SEED_DEMO !== "1") throw new SeedRefusedError();
}

export type SeedSummary = {
  familyId: FamilyId;
  /** False when the family already existed (a repeat run). */
  familyCreated: boolean;
  adults: number;
  kids: number;
  wishes: number;
  claims: number;
};

/** Checks the guard, then seeds `db`. The only entry point the CLI uses. */
export async function runSeed(env: SeedEnv, db: Db): Promise<SeedSummary> {
  assertSeedAllowed(env);
  return seedDemoFamily(db);
}

export async function seedDemoFamily(db: Db): Promise<SeedSummary> {
  // Adults are the only people with accounts: upsert each by email, then the first creates the
  // family and the rest join through its invite link, like real people do.
  const accounts = new Map<string, { id: string; name: string; email: string }>();
  for (const adult of DEMO_ADULTS) {
    const [user] = await db
      .insert(users)
      .values({ name: adult.name, email: adult.email })
      .onConflictDoUpdate({ target: users.email, set: { name: adult.name } })
      .returning({ id: users.id, name: users.name, email: users.email });
    accounts.set(adult.name, { id: user.id, name: adult.name, email: adult.email });
  }

  const [first, ...others] = DEMO_ADULTS;
  const { family, created } = await createFamilyWithOwner(
    db,
    accounts.get(first.name)!,
    DEMO_FAMILY_NAME,
  );
  const token = await activeInviteToken(db, family.id);
  if (!token) throw new Error("The demo family has no working invite link; reset it in Settings.");
  for (const adult of others) {
    const result = await joinByInvite(db, accounts.get(adult.name)!, token);
    if (result.status !== "member" || result.family.id !== family.id) {
      throw new Error(`${adult.name} could not join the demo family (${result.status}).`);
    }
  }

  // name -> member id, for adults and kids alike (the demo's names are unique).
  const memberIds = new Map<string, MemberId>();
  const actor = (name: string): AdultMember => ({
    id: memberIds.get(name)!,
    familyId: family.id,
    kind: "adult",
  });
  for (const adult of DEMO_ADULTS) {
    const [row] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(eq(members.familyId, family.id), eq(members.userId, accounts.get(adult.name)!.id)),
      );
    memberIds.set(adult.name, row.id);
  }

  for (const kid of DEMO_KIDS) {
    const manager = actor(kid.manager);
    const name = kidNameInput.parse(kid.name);
    const existing = (await kidsManagedBy(db, manager)).find((k) => k.displayName === name);
    memberIds.set(kid.name, (existing ?? (await addKid(db, manager, name))).id);
  }

  // Wishes go in list order, one insert each, so `items.seq` (the order a list shows) is the order
  // written in ./data.ts.
  const lists = [
    ...DEMO_ADULTS.map((a) => ({ owner: a.name, wishes: a.wishes })),
    ...DEMO_KIDS.map((k) => ({ owner: k.name, wishes: k.wishes })),
  ];
  const wishIds = new Map<string, Awaited<ReturnType<typeof itemsOnList>>[number]["id"]>();
  let wishes = 0;
  for (const { owner, wishes: list } of lists) {
    const target = await listOfMember(db, memberIds.get(owner)!);
    if (!target) throw new Error(`${owner} has no list.`);
    const have = new Set((await itemsOnList(db, target)).map((i) => i.title));
    for (const wish of list) {
      if (!have.has(wish.title)) await addItem(db, target, parseWish(wish));
    }
    for (const item of await itemsOnList(db, target))
      wishIds.set(`${owner}/${item.title}`, item.id);
    wishes += list.length;
  }

  for (const c of DEMO_CLAIMS) {
    const itemId = wishIds.get(`${c.owner}/${c.wish}`);
    if (!itemId) throw new Error(`No wish "${c.wish}" on ${c.owner}'s list.`);
    const result = await claimItem(db, actor(c.claimer), itemId);
    // Someone already has it: a repeat run, or a person's own change. Both leave it alone.
    if (!result.ok && result.reason !== "already_claimed") {
      throw new Error(`${c.claimer} could not claim "${c.wish}" (${result.reason}).`);
    }
  }

  return {
    familyId: family.id,
    familyCreated: created,
    adults: DEMO_ADULTS.length,
    kids: DEMO_KIDS.length,
    wishes,
    claims: DEMO_CLAIMS.length,
  };
}

/** A wish through the app's own `itemInput`, as the form would submit it. */
function parseWish(wish: DemoWish) {
  return itemInput.parse({
    title: wish.title,
    url: demoProductUrl(wish.slug),
    price: wish.price,
    note: wish.note ?? "",
  });
}
