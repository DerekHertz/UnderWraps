import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import type { AdultMember } from "@/auth/current";
import type { FamilyId, MemberId } from "@/db/ids";
import { families, members, users } from "@/db/schema";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  type FamilySummary,
} from "@/family/store";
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
  type DemoAdult,
  type DemoWish,
} from "./data";

// `pnpm db:seed`: the fictional Marigold family (./data.ts) built through the same store functions
// the app calls (family, kids, items, claims), so every database invariant and every zod rule
// applies to the demo data exactly as it does to a real family's. Re-running adds only what is
// missing; it never duplicates a row and never overwrites one. It refuses, before writing anything,
// if a demo address already belongs to a family that isn't the demo family.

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

export class SeedConflictError extends Error {
  constructor(email: string, familyName: string) {
    super(
      `Refusing to seed: ${email} already belongs to the family "${familyName}", which is not ` +
        "the demo family. Nothing was written. Seed a fresh database, or remove that membership " +
        "first.",
    );
    this.name = "SeedConflictError";
  }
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
  const demo = await demoFamilyIn(db);

  // Adults are the only people with accounts. A demo address someone already signed in with keeps
  // its user row, name included; the seed only adds the ones that are missing.
  const emails = DEMO_ADULTS.map((a) => a.email);
  await db
    .insert(users)
    .values(DEMO_ADULTS.map((a) => ({ name: a.name, email: a.email })))
    .onConflictDoNothing({ target: users.email });
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(inArray(users.email, emails));
  const userIds = new Map(rows.map((r) => [r.email, r.id]));
  // The family shows the demo's names, so a new member row is named from ./data.ts.
  const account = (adult: DemoAdult) => ({
    id: userIds.get(adult.email)!,
    name: adult.name,
    email: adult.email,
  });

  // The first adult creates the family and the rest join through its invite link, like real
  // people do. Joining is idempotent, so a repeat run (or one that stopped halfway) settles on the
  // same single membership for each adult.
  const { family, created } = demo
    ? { family: demo, created: false }
    : await createFamilyWithOwner(db, account(DEMO_ADULTS[0]), DEMO_FAMILY_NAME);
  const token = await activeInviteToken(db, family.id);
  if (!token) throw new Error("The demo family has no working invite link; reset it in Settings.");
  for (const adult of DEMO_ADULTS) {
    const result = await joinByInvite(db, account(adult), token);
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
      .where(and(eq(members.familyId, family.id), eq(members.userId, userIds.get(adult.email)!)));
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

/**
 * The demo family, if an earlier run made it, or null if no demo adult has a family yet. Throws
 * SeedConflictError when a demo adult belongs to any other family: one with another name, one
 * with an adult who isn't in the demo, or a second "demo" family. Reads only.
 */
async function demoFamilyIn(db: Db): Promise<FamilySummary | null> {
  const emails = new Set(DEMO_ADULTS.map((a) => a.email));
  const memberships = await db
    .select({ email: users.email, id: families.id, name: families.name })
    .from(users)
    .innerJoin(members, eq(members.userId, users.id))
    .innerJoin(families, eq(families.id, members.familyId))
    .where(inArray(users.email, [...emails]));
  // One row per family (any demo adult's address names it in an error).
  const found = [...new Map(memberships.map((m) => [m.id, m])).values()];
  for (const m of found) {
    const adults = await db
      .select({ email: users.email })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(members.familyId, m.id));
    const onlyDemoAdults = adults.every((a) => a.email !== null && emails.has(a.email));
    if (m.name !== DEMO_FAMILY_NAME || !onlyDemoAdults)
      throw new SeedConflictError(m.email!, m.name);
  }
  // Two families that each pass for the demo: joining either would split the demo adults.
  if (found.length > 1) throw new SeedConflictError(found[1].email!, found[1].name);
  return found[0] ? { id: found[0].id, name: found[0].name } : null;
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
