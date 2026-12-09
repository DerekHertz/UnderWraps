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

// The demo family is the one with the reserved DEMO_FAMILY_ID, never one recognized by its name.
// The seed is for a fresh database: it never completes or repairs a demo, and a refusal or any
// failure rolls the whole run back.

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

export async function runSeed(env: SeedEnv, db: Db): Promise<SeedSummary> {
  assertSeedAllowed(env);
  return seedDemoFamily(db);
}

/**
 * READ COMMITTED, set here as createFamilyWithOwner sets it: the seed creates its family through
 * that function inside this transaction, where its own isolation option is ignored (a nested
 * transaction is a savepoint).
 */
export function seedDemoFamily(db: Db): Promise<SeedSummary> {
  return db.transaction(
    async (tx) => {
      await lockOutMembershipWrites(tx);
      return seedLocked(tx);
    },
    { isolationLevel: "read committed" },
  );
}

/**
 * Users first, so nobody can register from here on; then every user row before families and
 * members, the order the app's create and join take them (lockUser), so neither deadlocks with it.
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
  const [user] = await db.select({ email: users.email }).from(users).limit(1);
  if (user) throw new SeedConflictError(`the user ${user.email}`);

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

  const owned = await createFamilyWithOwner(db, account(DEMO_ADULTS[0]), DEMO_FAMILY_NAME, {
    id: DEMO_FAMILY_ID,
  });
  if (owned.status !== "admitted") throw new Error("The demo family was put on the waitlist.");
  const { family } = owned;
  // The wishes are written directly, not through withEditableList, so hold the family row here.
  await lockFamily(db, family.id, "membership");
  const token = await activeInviteToken(db, family.id);
  if (!token) throw new Error("The new demo family has no invite link.");
  for (const adult of DEMO_ADULTS.slice(1)) {
    const result = await joinByInvite(db, account(adult), token);
    if (result.status !== "member") {
      throw new Error(`${adult.name} could not join the demo family (${result.status}).`);
    }
  }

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

/** So a demo database that real people have joined is never taken for an already seeded one. */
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
