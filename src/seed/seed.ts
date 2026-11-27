import { and, eq, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import type { AdultMember } from "@/auth/current";
import type { FamilyId, ItemId, MemberId } from "@/db/ids";
import { families, members, users } from "@/db/schema";
import { lockFamily } from "@/family/lock";
import { activeInviteToken, createFamilyWithOwner, joinByInvite } from "@/family/store";
import { claimItem } from "@/claims/store";
import { addItem, listOfMember } from "@/items/store";
import { itemInput } from "@/items/input";
import { addKid } from "@/kids/store";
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
// applies to the demo data exactly as it does to a real family's. The demo family is the one with
// the reserved DEMO_FAMILY_ID, never one recognized by its name or members (anyone can create a
// family called Marigold).
//
// The seed is for a fresh database. It runs in one transaction that first makes sign-ins that
// insert or update users, and every family and membership write, wait for it. Then:
// - the demo family is there: a repeat run, which writes nothing. It still refuses if the database
//   also has another family, a user who isn't a seed adult, or a kid the seed doesn't define.
// - the database has anything else in it: it refuses.
// - the database is empty: it writes the whole demo.
// It never completes or repairs a demo. A refusal, or any failure, rolls the whole run back.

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
      `Refusing to seed: this database has ${found}. The demo seed only runs on a fresh ` +
        "database. Nothing was written.",
    );
    this.name = "SeedConflictError";
  }
}

export type SeedSummary = {
  familyId: FamilyId;
  /** False on a repeat run, which writes nothing. */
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
    return seedLocked(tx);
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

async function seedLocked(db: Db): Promise<SeedSummary> {
  await refuseNonSeedRows(db);
  const summary = {
    familyId: DEMO_FAMILY_ID,
    adults: DEMO_ADULTS.length,
    kids: DEMO_KIDS.length,
    wishes: [...DEMO_ADULTS, ...DEMO_KIDS].reduce((n, p) => n + p.wishes.length, 0),
    claims: DEMO_CLAIMS.length,
  };
  const [demo] = await db
    .select({ id: families.id })
    .from(families)
    .where(eq(families.id, DEMO_FAMILY_ID));
  if (demo) return { ...summary, familyCreated: false };
  // No demo family, and refuseNonSeedRows allowed no other, so there are no families, and so no
  // members, lists, wishes or claims (each hangs off a family). Only users can be left.
  const [user] = await db.select({ email: users.email }).from(users).limit(1);
  if (user) throw new SeedConflictError(`the user ${user.email}`);

  // An empty database: write the whole demo. Adults are the only people with accounts.
  const created = await db
    .insert(users)
    .values(DEMO_ADULTS.map((a) => ({ name: a.name, email: a.email })))
    .returning({ id: users.id, email: users.email });
  const userIds = new Map(created.map((r) => [r.email, r.id]));
  const account = (adult: DemoAdult) => ({
    id: userIds.get(adult.email)!,
    name: adult.name,
    email: adult.email,
  });

  // The first adult creates the family and the rest join through its invite link, like real
  // people do.
  const { family } = await createFamilyWithOwner(
    db,
    account(DEMO_ADULTS[0]),
    DEMO_FAMILY_NAME,
    DEMO_FAMILY_ID,
  );
  // The rest writes inside the family, some of it (the wishes) directly: hold its row as every
  // membership change does (src/family/lock.ts).
  await lockFamily(db, family.id, "membership");
  const token = await activeInviteToken(db, family.id);
  if (!token) throw new Error("The new demo family has no invite link.");
  for (const adult of DEMO_ADULTS.slice(1)) {
    const result = await joinByInvite(db, account(adult), token);
    if (result.status !== "member") {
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
    const added = await addKid(db, actor(kid.manager), kidNameInput.parse(kid.name));
    if (!added) throw new Error(`${kid.manager} could not add ${kid.name}.`);
    memberIds.set(kid.name, added.id);
  }

  // Wishes go in list order, one insert each, so `items.seq` (the order a list shows) is the order
  // written in ./data.ts.
  const wishIds = new Map<string, ItemId>();
  for (const person of [...DEMO_ADULTS, ...DEMO_KIDS]) {
    const target = await listOfMember(db, memberIds.get(person.name)!);
    if (!target) throw new Error(`${person.name} has no list.`);
    for (const wish of person.wishes) {
      const item = await addItem(db, target, parseWish(wish));
      wishIds.set(`${person.name}/${wish.title}`, item.id);
    }
  }

  for (const c of DEMO_CLAIMS) {
    const itemId = wishIds.get(`${c.owner}/${c.wish}`);
    if (!itemId) throw new Error(`No wish "${c.wish}" on ${c.owner}'s list.`);
    const result = await claimItem(db, actor(c.claimer), itemId);
    if (!result.ok) throw new Error(`${c.claimer} could not claim "${c.wish}" (${result.reason}).`);
  }

  return { ...summary, familyCreated: true };
}

/**
 * Throws SeedConflictError when the database has any family but the demo family, any user who
 * isn't a seed adult, or any kid who isn't one of DEMO_KIDS (or is a second of the same name), so
 * a demo database that real people have joined is never taken for an already seeded one.
 */
async function refuseNonSeedRows(db: Db) {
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
  // is the kids: each must be one of DEMO_KIDS, once.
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
}

/** A wish through the app's own `itemInput`, as the form would submit it. */
function parseWish(wish: DemoWish) {
  return itemInput.parse({
    title: wish.title,
    url: demoProductUrl(wish.slug),
    price: wish.price,
    note: wish.note ?? "",
    image: "",
    priority: false,
  });
}
