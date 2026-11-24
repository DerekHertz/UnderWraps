// Two-session tests for kid_has_manager. PGlite has a single connection, so
// concurrency needs a real Postgres server: set TEST_POSTGRES_URL to a role
// that may CREATE DATABASE (CI runs a postgres service for this; see README).
// Each run migrates a throwaway database and drops it afterwards.
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, MIGRATIONS_FOLDER } from "./client";
import type { MemberId } from "./ids";
import { kidManagers, members } from "./schema";
import { addAdult, addKid, createFamily, pgError, PG } from "./test-fixtures";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

// Run on its own connection: pg_stat_activity is snapshotted once per transaction.
async function waitsOnLock(observer: Pool, pid: number) {
  const { rows } = await observer.query<{ wait_event_type: string | null }>(
    "select wait_event_type from pg_stat_activity where pid = $1",
    [pid],
  );
  return rows[0]?.wait_event_type === "Lock";
}

async function waitFor(condition: () => Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe.skipIf(!serverUrl)("kid_has_manager on a real Postgres server", () => {
  const dbName = `gift_test_${crypto.randomUUID().replaceAll("-", "")}`;
  let dbUrl: string;
  let pool: Pool;
  let db: Db;
  const sessions: Client[] = [];

  async function session() {
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    sessions.push(client);
    return client;
  }

  async function managerCount(kidId: MemberId) {
    const rows = await db.select().from(kidManagers).where(eq(kidManagers.kidMemberId, kidId));
    return rows.length;
  }

  beforeAll(async () => {
    const admin = new Client({ connectionString: serverUrl });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    await admin.end();
    const url = new URL(serverUrl!);
    url.pathname = `/${dbName}`;
    dbUrl = url.toString();
    pool = new Pool({ connectionString: dbUrl });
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

  it("runs at the server's default READ COMMITTED isolation", async () => {
    const s = await session();
    const { rows } = await s.query("show transaction_isolation");
    expect(rows[0].transaction_isolation).toBe("read committed");
  });

  it("a sequential removal of the last manager is rejected", async () => {
    const familyId = await createFamily(db);
    const mom = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [mom.id]);

    expect(
      await pgError(db.delete(kidManagers).where(eq(kidManagers.kidMemberId, kid.id))),
    ).toEqual({ code: PG.checkViolation, constraint: "kid_has_manager" });
    expect(await pgError(db.delete(members).where(eq(members.id, mom.id)))).toEqual({
      code: PG.checkViolation,
      constraint: "kid_has_manager",
    });
    expect(await managerCount(kid.id)).toBe(1);
  });

  it("two sessions removing a kid's two managers cannot both commit", async () => {
    const familyId = await createFamily(db);
    const mom = await addAdult(db, familyId);
    const dad = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [mom.id, dad.id]);
    const [a, b] = [await session(), await session()];
    const removeLink = (s: Client, manager: MemberId) =>
      s.query("delete from kid_managers where kid_member_id = $1 and manager_member_id = $2", [
        kid.id,
        manager,
      ]);
    // SET CONSTRAINTS ... IMMEDIATE runs the deferred check now instead of at
    // COMMIT. It pins the interleaving that loses the race: both sessions run
    // their check before either commits, each still seeing the other's link.
    const checkNow = (s: Client) =>
      s.query("set constraints kid_managers_kid_has_manager immediate");

    await a.query("begin");
    await removeLink(a, mom.id);
    await checkNow(a); // passes: dad's link is still there

    await b.query("begin");
    await removeLink(b, dad.id);
    const bPid = (await b.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
    let bSettled = false;
    const bCheck = checkNow(b).then(
      () => null,
      (error: { code?: string; constraint?: string }) => ({
        code: error.code,
        constraint: error.constraint,
      }),
    );
    void bCheck.finally(() => (bSettled = true));

    // Commit A only once B's check has run to completion or is blocked on a
    // lock, so B's check never starts after A's commit by network timing alone.
    await waitFor(async () => bSettled || (await waitsOnLock(pool, bPid)));
    await a.query("commit");
    const bError = await bCheck;
    await b.query(bError ? "rollback" : "commit");

    expect({ bError, managersLeft: await managerCount(kid.id) }).toEqual({
      bError: { code: PG.checkViolation, constraint: "kid_has_manager" },
      managersLeft: 1,
    });
  });
});
