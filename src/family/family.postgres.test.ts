// Concurrency for joins and invite resets. PGlite has a single connection, so this needs a real
// Postgres server: set TEST_POSTGRES_URL to a role that may CREATE DATABASE (CI runs one; see
// README). Each run migrates a throwaway database and drops it afterwards.
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { newInviteToken, type FamilyId } from "@/db/ids";
import { invites, lists, members, users } from "@/db/schema";
import { createTestDatabase, pauseAfter, waitFor, type TestDatabase } from "@/db/test-postgres";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  rotateInvite,
  type FamilyUser,
} from "./store";
import { admitted } from "./test-create";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

describe.skipIf(!serverUrl)("family membership on a real Postgres server", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;

  async function session() {
    const client = await testDb.connect();
    const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
    const sessionDb: Db = drizzle({ client });
    return { client, pid, db: sessionDb };
  }

  /** Whether backend `pid` is blocked on a lock (pg_stat_activity, read on its own connection). */
  async function waitsOnLock(pid: number) {
    const { rows } = await pool.query<{ wait_event_type: string | null }>(
      "select wait_event_type from pg_stat_activity where pid = $1",
      [pid],
    );
    return rows[0]?.wait_event_type === "Lock";
  }

  async function person(name: string): Promise<FamilyUser> {
    const [user] = await db
      .insert(users)
      .values({ name, email: `${crypto.randomUUID()}@example.test` })
      .returning();
    return user;
  }

  async function memberRows(userId: string) {
    return db.select().from(members).where(eq(members.userId, userId));
  }

  async function activeTokens(familyId: FamilyId) {
    const rows = await db
      .select({ token: invites.token })
      .from(invites)
      .where(and(eq(invites.familyId, familyId), isNull(invites.revokedAt)));
    return rows.map((r) => r.token);
  }

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 12 });
    ({ pool, db } = testDb);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("concurrent joins by one user end in one membership and one list", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield"));
    const token = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");

    const results = await Promise.all(
      Array.from({ length: 8 }, () => joinByInvite(db, ben, token)),
    );

    expect(results.map((r) => r.status)).toEqual(Array(8).fill("member"));
    const rows = await memberRows(ben.id);
    expect(rows).toHaveLength(1);
    expect(await db.select().from(lists).where(eq(lists.memberId, rows[0].id))).toHaveLength(1);
  });

  it("a join waits for the same user's in-flight join and then finds them a member", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield"));
    const token = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");
    const [a, b] = [await session(), await session()];

    // Session A is another request joining Ben: it holds his membership lock, member row and list
    // inserted, not committed.
    await a.client.query("begin");
    await a.client.query("select id from users where id = $1 for no key update", [ben.id]);
    const { rows } = await a.client.query<{ id: string }>(
      "insert into members (family_id, kind, user_id, display_name) values ($1, 'adult', $2, 'Ben') returning id",
      [family.id, ben.id],
    );
    await a.client.query("insert into lists (member_id, family_id) values ($1, $2)", [
      rows[0].id,
      family.id,
    ]);

    let settled = false;
    const bJoin = joinByInvite(b.db, ben, token).then(
      (decision) => ({ status: decision.status }),
      (error: unknown) => ({ error: String((error as Error).cause ?? error) }),
    );
    void bJoin.finally(() => (settled = true));
    await waitFor(async () => settled || (await waitsOnLock(b.pid)));
    await a.client.query("commit");

    expect(await bJoin).toEqual({ status: "member" });
    expect(await memberRows(ben.id)).toHaveLength(1);
  });

  it("concurrent creates by one user make one family", async () => {
    const ann = await person("Ann");
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => admitted(createFamilyWithOwner(db, ann, `Family ${i}`))),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.family.id)).size).toBe(1);
    expect(await memberRows(ann.id)).toHaveLength(1);
  });

  it("concurrent resets leave exactly one working link", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield"));
    const [owner] = await memberRows(ann.id);

    const issued = await Promise.all(
      Array.from({ length: 6 }, () => rotateInvite(db, family.id, owner.id)),
    );

    const active = await activeTokens(family.id);
    expect(active).toHaveLength(1);
    expect(issued).toContain(active[0]);
  });

  it("a reset waits for an in-flight reset instead of colliding with its new link", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield"));
    const [owner] = await memberRows(ann.id);
    const [a, b] = [await session(), await session()];
    const aToken = newInviteToken();

    // Session A is mid-reset: family locked, old link revoked, its new link inserted, not committed.
    await a.client.query("begin");
    await a.client.query("select id from families where id = $1 for no key update", [family.id]);
    await a.client.query(
      "update invites set revoked_at = now() where family_id = $1 and revoked_at is null",
      [family.id],
    );
    await a.client.query(
      "insert into invites (family_id, created_by_member_id, token) values ($1, $2, $3)",
      [family.id, owner.id, aToken],
    );

    let settled = false;
    const bReset = rotateInvite(b.db, family.id, owner.id).then(
      (token) => ({ token }),
      (error: unknown) => ({ error: String((error as Error).cause ?? error) }),
    );
    void bReset.finally(() => (settled = true));
    await waitFor(async () => settled || (await waitsOnLock(b.pid)));
    await a.client.query("commit");

    const result = await bReset;
    expect(result).toEqual({ token: expect.any(String) });
    expect(await activeTokens(family.id)).toEqual([(result as { token: string }).token]);
  });

  it("a join racing a reset of its link waits, then sees the link revoked", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield"));
    const oldToken = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");
    const [a, b] = [await session(), await session()];

    // Session A is a reset that has revoked the link but not committed yet. Like every change to
    // a family's invites, it holds the family row's membership lock (src/family/lock.ts).
    await a.client.query("begin");
    await a.client.query("select id from families where id = $1 for no key update", [family.id]);
    await a.client.query("update invites set revoked_at = now() where token = $1", [oldToken]);

    let settled = false;
    const bJoin = joinByInvite(b.db, ben, oldToken);
    void bJoin.finally(() => (settled = true));
    await waitFor(async () => settled || (await waitsOnLock(b.pid)));
    await a.client.query("commit");

    expect(await bJoin).toEqual({ status: "invalid" });
    expect(await memberRows(ben.id)).toEqual([]);
  });

  it("a reset that lands after a join locked the link lets the join finish, then revokes it", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield"));
    const [owner] = await memberRows(ann.id);
    const oldToken = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");
    const [a, b] = [await session(), await session()];

    // Session A is Ben's join, paused right after it locks the family the invite opens.
    const lockedInvite = pauseAfter(a.client, /from "families"[\s\S]* for no key update/i);
    const settle = <T>(p: Promise<T>) =>
      p.then(
        (value) => ({ value }),
        (error: unknown) => ({ error: String((error as Error).cause ?? error) }),
      );
    const aJoin = settle(joinByInvite(a.db, ben, oldToken));
    await lockedInvite.reached;

    // Session B resets the link and queues behind the join's family lock.
    let resetSettled = false;
    const bReset = settle(rotateInvite(b.db, family.id, owner.id));
    void bReset.finally(() => (resetSettled = true));
    await waitFor(async () => resetSettled || (await waitsOnLock(b.pid)));

    lockedInvite.release();
    const [joined, reset] = await Promise.all([aJoin, bReset]);

    expect(joined).toEqual({ value: { status: "member", family } });
    expect(reset).toEqual({ value: expect.any(String) });
    const rows = await memberRows(ben.id);
    expect(rows).toHaveLength(1);
    expect(await db.select().from(lists).where(eq(lists.memberId, rows[0].id))).toHaveLength(1);
    expect(await activeTokens(family.id)).toEqual([(reset as { value: string }).value]);
  });
});
