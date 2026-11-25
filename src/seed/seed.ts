import { and, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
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
  DEMO_FAMILY_ID,
  DEMO_FAMILY_NAME,
  DEMO_KIDS,
  demoProductUrl,
  type DemoAdult,
  type DemoWish,
} from "./data";

// `pnpm db:seed`: the fictional Marigold family (./data.ts) built through the same store functions
// the app calls (family, kids, items, claims), so every database invariant and every zod rule
// applies to the demo data exactly as it does to a real family's. Re-running adds only what is
// missing; it never duplicates a row and never overwrites one. The demo family is the one with the
// reserved DEMO_FAMILY_ID, never one recognized by its name or members (anyone can create a family
// called Marigold).
//
// The seed is for a fresh or demo-only database. It runs in one transaction that first locks out
// every sign-in and membership write, then refuses if the database holds any other family, any user
// who isn't a seed adult, or any kid the seed doesn't define. A refusal, or any failure later on,
// rolls the whole run back.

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
  constructor(found: string) {
    super(
      `Refusing to seed: this database has ${found}. The demo seed only runs on a fresh or ` +
        "demo-only database. Nothing was written.",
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

export function seedDemoFamily(db: Db): Promise<SeedSummary> {
  return db.transaction(async (tx) => {
    await lockOutMembershipWrites(tx);
    return seedLocked(tx, await demoFamilyIn(tx));
  });
}

/**
 * The seed's first statements, before it reads anything. The locks last until it commits or rolls
 * back, and are taken in the order the app takes them:
 * 1. users, against inserts and updates: a sign-in already writing finishes first, a later one
 *    waits for the seed. Nobody can register from here on, so step 2 sees every user.
 * 2. every user's row, as the app's create and join do for their one user first (lockUser,
 *    src/family/store.ts): one already under way finishes first, a later one waits for the seed.
 * 3. families and members, against the remaining writes (adding a kid).
 * SHARE ROW EXCLUSIVE leaves alone the row share that foreign-key checks take, so a kid insert,
 * which holds members while it checks users and families, never waits on the seed.
 */
async function lockOutMembershipWrites(tx: Db) {
  await tx.execute(sql`lock table users in share row exclusive mode`);
  await tx.execute(sql`select from users for no key update`);
  await tx.execute(sql`lock table families, members in share row exclusive mode`);
}

async function seedLocked(db: Db, demo: FamilySummary | null): Promise<SeedSummary> {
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
    : await createFamilyWithOwner(db, account(DEMO_ADULTS[0]), DEMO_FAMILY_NAME, DEMO_FAMILY_ID);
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
 * The demo family (the row with DEMO_FAMILY_ID), or null before the first run. Throws
 * SeedConflictError when the database has any other family, any user who isn't a seed adult, or
 * any kid who isn't one of DEMO_KIDS (or is a second of the same name).
 */
async function demoFamilyIn(db: Db): Promise<FamilySummary | null> {
  const [other] = await db
    .select({ name: families.name })
    .from(families)
    .where(ne(families.id, DEMO_FAMILY_ID))
    .limit(1);
  if (other) throw new SeedConflictError(`the family "${other.name}"`);
  const emails = DEMO_ADULTS.map((a) => a.email);
  const [stranger] = await db
    .select({ email: users.email })
    .from(users)
    .where(or(isNull(users.email), notInArray(users.email, emails)))
    .limit(1);
  if (stranger) throw new SeedConflictError(`the user ${stranger.email ?? "(no email)"}`);
  // Kids have no user row, so the user check can't see them. Every adult member is a seed adult
  // (the check above covers every user, and families holds only the demo family), so what is left
  // is the kids: each must be one of DEMO_KIDS, once. Seed kids already there are a resumed run.
  const kids = await db
    .select({ name: members.displayName })
    .from(members)
    .where(eq(members.kind, "kid"));
  const known = new Set<string>(DEMO_KIDS.map((k) => kidNameInput.parse(k.name)));
  const seen = new Set<string>();
  for (const { name } of kids) {
    if (!known.has(name) || seen.has(name)) throw new SeedConflictError(`the kid "${name}"`);
    seen.add(name);
  }
  const [demo] = await db
    .select({ id: families.id, name: families.name })
    .from(families)
    .where(eq(families.id, DEMO_FAMILY_ID));
  return demo ?? null;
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
