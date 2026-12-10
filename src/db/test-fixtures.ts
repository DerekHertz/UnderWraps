// Test-only builders. All data is fake (example.test emails, invented names).
import { eq } from "drizzle-orm";
import type { Db } from "./client";
import type { FamilyId, ItemId, ListId, MemberId } from "./ids";
import {
  claimContributors,
  claims,
  families,
  items,
  kidManagers,
  lists,
  members,
  users,
} from "./schema";

export type TestMember = { id: MemberId; familyId: FamilyId; listId: ListId };

export async function createFamily(db: Db, name = "Example Family"): Promise<FamilyId> {
  const [family] = await db.insert(families).values({ name }).returning();
  return family.id;
}

export async function addAdult(
  db: Db,
  familyId: FamilyId,
  displayName = "Test Adult",
): Promise<TestMember> {
  const [user] = await db
    .insert(users)
    .values({ name: displayName, email: `${crypto.randomUUID()}@example.test` })
    .returning();
  const [member] = await db
    .insert(members)
    .values({ familyId, kind: "adult", userId: user.id, displayName })
    .returning();
  return withList(db, member.id, familyId);
}

/**
 * Waits until the clock has passed the current millisecond, so a row written next gets a later
 * created_at than any written before. PGlite's now() is only millisecond-precise, so rows written
 * back to back can tie, and an order by (created_at, id) then falls to their random ids.
 */
export async function nextMillisecond(): Promise<void> {
  const now = Date.now();
  while (Date.now() <= now) await new Promise((resolve) => setTimeout(resolve, 1));
}

/** Kid + manager links in one transaction, as the kid_has_manager trigger requires. */
export async function addKid(
  db: Db,
  familyId: FamilyId,
  managers: MemberId[],
  displayName = "Test Kid",
): Promise<TestMember> {
  const kidId = await db.transaction(async (tx) => {
    const [kid] = await tx
      .insert(members)
      .values({ familyId, kind: "kid", displayName })
      .returning();
    if (managers.length > 0) {
      await tx
        .insert(kidManagers)
        .values(
          managers.map((managerMemberId) => ({ familyId, kidMemberId: kid.id, managerMemberId })),
        );
    }
    return kid.id;
  });
  return withList(db, kidId, familyId);
}

async function withList(db: Db, memberId: MemberId, familyId: FamilyId): Promise<TestMember> {
  const [list] = await db.insert(lists).values({ memberId, familyId }).returning();
  return { id: memberId, familyId, listId: list.id };
}

export async function addItem(
  db: Db,
  owner: TestMember,
  values: Partial<
    Pick<
      typeof items.$inferInsert,
      "id" | "title" | "url" | "priceCents" | "note" | "imageUrl" | "priority" | "createdAt"
    >
  > = {},
): Promise<ItemId> {
  const [item] = await db
    .insert(items)
    .values({
      listId: owner.listId,
      ownerMemberId: owner.id,
      familyId: owner.familyId,
      title: "Example board game",
      url: "https://shop.example.test/board-game",
      priceCents: 2499,
      ...values,
    })
    .returning();
  return item.id;
}

export function claim(db: Db, itemId: ItemId, owner: TestMember, claimer: MemberId) {
  return db
    .insert(claims)
    .values({
      itemId,
      ownerMemberId: owner.id,
      familyId: owner.familyId,
      claimerMemberId: claimer,
    })
    .returning();
}

/** `memberId` chips in on `claimRow` (a row `claim()` returned), straight into the table. */
export function contribute(db: Db, claimRow: typeof claims.$inferSelect, memberId: MemberId) {
  return db
    .insert(claimContributors)
    .values({
      claimId: claimRow.id,
      familyId: claimRow.familyId,
      ownerMemberId: claimRow.ownerMemberId,
      claimerMemberId: claimRow.claimerMemberId,
      memberId,
    })
    .returning();
}

/** Awaits a query expected to fail and returns the Postgres error's code and constraint. */
export async function pgError(query: PromiseLike<unknown>) {
  try {
    await query;
  } catch (error) {
    const pg = (error instanceof Error && error.cause ? error.cause : error) as {
      code?: string;
      constraint?: string;
    };
    return { code: pg.code, constraint: pg.constraint };
  }
  throw new Error("expected the query to be rejected");
}

export const PG = {
  uniqueViolation: "23505",
  foreignKeyViolation: "23503",
  checkViolation: "23514",
} as const;

/**
 * The claim rows in a family or on one item, for tests that check what a delete took with it.
 * Tests outside src/db and src/claims can't import the claims table (the #9 import ban).
 */
export function claimRows(db: Db, where: { familyId: FamilyId } | { itemId: ItemId }) {
  return db
    .select({ itemId: claims.itemId, claimerMemberId: claims.claimerMemberId })
    .from(claims)
    .where(
      "familyId" in where ? eq(claims.familyId, where.familyId) : eq(claims.itemId, where.itemId),
    );
}
