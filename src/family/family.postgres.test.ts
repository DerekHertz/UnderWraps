// Concurrency for joins and invite resets. PGlite has a single connection, so this needs a real
// Postgres server: set TEST_POSTGRES_URL to a role that may CREATE DATABASE (CI runs one; see
// README). Each run migrates a throwaway database and drops it afterwards.
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, MIGRATIONS_FOLDER } from "@/db/client";
import { newInviteToken, type FamilyId } from "@/db/ids";
import { invites, lists, members, users } from "@/db/schema";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  rotateInvite,
  type FamilyUser,
} from "./store";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

async function waitFor(condition: () => Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe.skipIf(!serverUrl)("family membership on a real Postgres server", () => {
  const dbName = `gift_test_${crypto.randomUUID().replaceAll("-", "")}`;
  let dbUrl: string;
  let pool: Pool;
  let db: Db;
  const sessions: Client[] = [];

  async function session() {
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    sessions.push(client);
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
    const admin = new Client({ connectionString: serverUrl });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    await admin.end();
    const url = new URL(serverUrl!);
    url.pathname = `/${dbName}`;
    dbUrl = url.toString();
    pool = new Pool({ connectionString: dbUrl, max: 12 });
    const pgDb = drizzle({ client: pool });
    await migrate(pgDb, { migrationsFolder: MIGRATIONS_FOLDER });
    db = pgDb;
  });

  afterAll(async () => {
    await Promise.all(sessions.map((s) => s.end().catch(() => {})));
    await pool?.end();
    const admin = new Client({ connectionString: serverUrl });
    await admin.connect();
    await admin.query(`drop database if exists ${dbName} with (force)`);
    await admin.end();
  });

  it("concurrent joins by one user end in one membership and one list", async () => {
    const ann = await person("Ann");
    const { family } = await createFamilyWithOwner(db, ann, "Whitfield");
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
    const { family } = await createFamilyWithOwner(db, ann, "Whitfield");
    const token = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");
    const [a, b] = [await session(), await session()];

    // Session A is another request joining Ben: it holds his membership lock, member row and list
    // inserted, not committed.
    await a.client.query("begin");
    await a.client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `family-membership:${ben.id}`,
    ]);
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
      Array.from({ length: 6 }, (_, i) => createFamilyWithOwner(db, ann, `Family ${i}`)),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.family.id)).size).toBe(1);
    expect(await memberRows(ann.id)).toHaveLength(1);
  });

  it("concurrent resets leave exactly one working link", async () => {
    const ann = await person("Ann");
    const { family } = await createFamilyWithOwner(db, ann, "Whitfield");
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
    const { family } = await createFamilyWithOwner(db, ann, "Whitfield");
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
    const { family } = await createFamilyWithOwner(db, ann, "Whitfield");
    const oldToken = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");
    const [a, b] = [await session(), await session()];

    // Session A has revoked the link but not committed yet.
    await a.client.query("begin");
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
    const { family } = await createFamilyWithOwner(db, ann, "Whitfield");
    const [owner] = await memberRows(ann.id);
    const oldToken = (await activeInviteToken(db, family.id))!;
    const ben = await person("Ben");
    const [a, b] = [await session(), await session()];

    // Session A is Ben's join, paused right after it share-locks the invite.
    const lockedInvite = pauseAfter(a.client, /for share/i);
    const settle = <T>(p: Promise<T>) =>
      p.then(
        (value) => ({ value }),
        (error: unknown) => ({ error: String((error as Error).cause ?? error) }),
      );
    const aJoin = settle(joinByInvite(a.db, ben, oldToken));
    await lockedInvite.reached;

    // Session B resets the link and queues behind the join's invite lock.
    let resetSettled = false;
    const bReset = settle(rotateInvite(b.db, family.id, owner.id));
    void bReset.finally(() => (resetSettled = true));
    await waitFor(async () => resetSettled || (await waitsOnLock(b.pid)));

    // The join now inserts Ben's member row and list, which checks the family row's key.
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

/**
 * Holds the client's next query matching `pattern` after it returns, until `release()`; the
 * transaction keeps whatever locks that query took while it waits.
 */
function pauseAfter(client: Client, pattern: RegExp) {
  let reached!: () => void;
  let release!: () => void;
  const reachedP = new Promise<void>((resolve) => (reached = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
  let armed = true;
  (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
    const result = await query(...args);
    const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
    if (armed && text && pattern.test(text)) {
      armed = false;
      reached();
      await released;
    }
    return result;
  };
  return { reached: reachedP, release };
}
