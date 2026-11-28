// The new leave (#50) against a join still running the previous release, as happens while a deploy
// rolls out: both write the same database, and only the new code takes the family lock (./lock.ts).
// Codex's two schedules from PR #58 review round 4, on a real Postgres server. No family lock guard
// here: the old join could never satisfy it. Needs TEST_POSTGRES_URL (see README).
import { and, asc, count, eq, isNull } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import type { FamilyId, InviteToken, MemberId } from "@/db/ids";
import { families, invites, lists, members, users } from "@/db/schema";
import { createTestDatabase, pauseAfter, type TestDatabase } from "@/db/test-postgres";
import { blockedOrDone, openSession, settle, type Session } from "@/db/test-races";
import {
  activeInviteToken,
  createFamilyWithOwner,
  decideJoin,
  displayNameFor,
  leaveFamily,
  type FamilySummary,
  type FamilyUser,
  type JoinDecision,
} from "./store";

// ---------------------------------------------------------------------------------------------
// FIXTURE: the previous release's join, copied verbatim from main at cddb663
// (src/family/store.ts: lockUser, addAdult, familyOfUser, joinByInvite). Do not "fix" it: it is
// the code a request may still be running mid-deploy. It locks the user, then the invite FOR SHARE,
// and its inserts take only FOR KEY SHARE on the family row (the foreign-key check).
// ---------------------------------------------------------------------------------------------
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function previousLockUser(tx: Tx, userId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
}

async function previousAddAdult(tx: Tx, familyId: FamilyId, user: FamilyUser): Promise<MemberId> {
  const [member] = await tx
    .insert(members)
    .values({ familyId, kind: "adult", userId: user.id, displayName: displayNameFor(user) })
    .returning({ id: members.id });
  await tx.insert(lists).values({ memberId: member.id, familyId });
  return member.id;
}

async function previousFamilyOfUser(db: Db, userId: string): Promise<FamilySummary | null> {
  const [row] = await db
    .select({ id: families.id, name: families.name })
    .from(members)
    .innerJoin(families, eq(families.id, members.familyId))
    .where(eq(members.userId, userId))
    .orderBy(asc(members.createdAt), asc(members.id))
    .limit(1);
  return row ?? null;
}

function previousJoinByInvite(db: Db, user: FamilyUser, token: InviteToken): Promise<JoinDecision> {
  return db.transaction(async (tx) => {
    await previousLockUser(tx, user.id);
    const [invited] = await tx
      .select({ id: families.id, name: families.name })
      .from(invites)
      .innerJoin(families, eq(families.id, invites.familyId))
      .where(and(eq(invites.token, token), isNull(invites.revokedAt)))
      .for("share", { of: invites });
    const decision = decideJoin(invited ?? null, await previousFamilyOfUser(tx, user.id));
    if (decision.status !== "open") return decision;
    await previousAddAdult(tx, decision.family.id, user);
    return { status: "member", family: decision.family };
  });
}
// ------------------------------------- end of fixture -----------------------------------------

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

const FAMILY = "Whitfield";

describe.skipIf(!serverUrl)("the last adult leaving vs a join on the previous release", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;
  let joiner: Session;
  let leaver: Session;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 4 });
    ({ pool, db } = testDb);
    [joiner, leaver] = [await openSession(testDb), await openSession(testDb)];
  }, 60_000);

  afterAll(async () => {
    await testDb?.drop();
  }, 60_000);

  async function user(name: string): Promise<FamilyUser> {
    const [row] = await db
      .insert(users)
      .values({ name, email: `${crypto.randomUUID()}@example.test` })
      .returning();
    return row;
  }

  /** Ann alone in the Whitfield family, with its invite link; Cleo about to join through it. */
  async function setup() {
    const [ann, cleo] = [await user("Ann"), await user("Cleo")];
    const { family } = await createFamilyWithOwner(db, ann, FAMILY);
    const [annMember] = await db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.userId, ann.id));
    const token = (await activeInviteToken(db, family.id))!;
    return { familyId: family.id, ann, annMember: annMember.id, cleo, token };
  }

  async function rowsAfter(familyId: FamilyId, cleo: FamilyUser) {
    const n = async (rows: Promise<{ n: number }[]>) => (await rows)[0].n;
    return {
      families: await n(db.select({ n: count() }).from(families).where(eq(families.id, familyId))),
      joinedMembers: await n(
        db.select({ n: count() }).from(members).where(eq(members.userId, cleo.id)),
      ),
      lists: await n(db.select({ n: count() }).from(lists).where(eq(lists.familyId, familyId))),
    };
  }

  /**
   * Starts the old join, pauses it right after its query matching `pauseAt` (holding its locks),
   * runs Ann's confirmed leave until it blocks or finishes, then lets the join commit.
   */
  async function race(pauseAt: RegExp) {
    const fx = await setup();
    const paused = pauseAfter(joiner.client, pauseAt);
    const join = settle(previousJoinByInvite(joiner.db, fx.cleo, fx.token as InviteToken));
    await paused.reached;
    const leave = settle(leaveFamily(leaver.db, fx.ann.id, fx.annMember, FAMILY));
    await blockedOrDone(pool, leaver.pid, leave);
    paused.release();
    const [joined, left] = [await join, await leave];
    const [creator] = await db
      .select({ name: users.name })
      .from(families)
      .innerJoin(members, eq(members.id, families.createdByMemberId))
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(families.id, fx.familyId));
    return {
      join: joined,
      leave: left,
      rows: await rowsAfter(fx.familyId, fx.cleo),
      creator: creator?.name ?? null,
    };
  }

  it("schedule 1: the join paused after inserting its list keeps its member and list", async () => {
    const { join, leave, rows, creator } = await race(/insert into "lists"/);
    console.log("schedule 1", JSON.stringify({ join, leave, rows }));
    expect(join).toMatchObject({ value: { status: "member" } });
    // Cleo is in by the time the delete runs, so Ann isn't the last adult: she just leaves, as if
    // Cleo had joined first, and Cleo inherits the family with her list.
    expect(leave).toEqual({ value: { status: "left" } });
    expect(rows).toEqual({ families: 1, joinedMembers: 1, lists: 1 });
    expect(creator).toBe("Cleo");
  }, 30_000);

  it("schedule 2: the join paused after locking the invite deadlocks the leave into a retry", async () => {
    const { join, leave, rows, creator } = await race(/for share of "invites"/);
    console.log("schedule 2", JSON.stringify({ join, leave, rows }));
    expect(join).toMatchObject({ value: { status: "member" } });
    // Postgres aborts the leave whole: nothing of it stays, and Ann is asked to look again.
    expect(leave).toEqual({ value: { status: "retry" } });
    expect(rows).toEqual({ families: 1, joinedMembers: 1, lists: 2 });
    expect(creator).toBe("Ann");
  }, 30_000);
});
