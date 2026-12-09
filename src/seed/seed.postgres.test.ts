// PGlite has one connection, so these races need a real Postgres: TEST_POSTGRES_URL, as a role that
// may CREATE DATABASE. A deadlock surfaces as 40P01, after deadlock_timeout, in whichever
// transaction loses.
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { families, members, users } from "@/db/schema";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { activeInviteToken, createFamilyWithOwner, joinByInvite } from "@/family/store";
import { addKid } from "@/kids/store";
import { DEMO_ADULTS, DEMO_FAMILY_ID, DEMO_KIDS } from "./data";
import { SeedConflictError, seedDemoFamily } from "./seed";
import { admitted } from "@/family/test-create";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

const [OPAL, BASIL] = DEMO_ADULTS;

async function waitFor(condition: () => Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function settle<T>(promise: Promise<T>): Promise<T | unknown> {
  return promise.then(
    (value) => value,
    (error: unknown) => error,
  );
}

describe.skipIf(!serverUrl)("demo seed on a real Postgres server", () => {
  let testDb: TestDatabase;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 4 });
    ({ db } = testDb);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  beforeEach(async () => {
    await db.execute(sql`truncate users, families cascade`);
  });

  async function session() {
    const client = await testDb.connect();
    const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
    return { pid, client, db: drizzle({ client }) as Db };
  }

  async function waitsOnLock(pid: number) {
    const { rows } = await testDb.pool.query<{ wait_event_type: string | null }>(
      "select wait_event_type from pg_stat_activity where pid = $1",
      [pid],
    );
    return rows[0]?.wait_event_type === "Lock";
  }

  async function hold(lockTable: string) {
    const { client } = await session();
    await client.query("begin");
    await client.query(lockTable);
    return () => client.query("commit");
  }

  async function seedUntilBlocked() {
    const s = await session();
    const seeding = settle(seedDemoFamily(s.db).then(() => "seeded"));
    await waitFor(() => waitsOnLock(s.pid));
    return { seeding };
  }

  async function signIn(db: Db, adult: { name: string; email: string }) {
    const [user] = await db
      .insert(users)
      .values(adult)
      .onConflictDoUpdate({ target: users.email, set: { name: adult.name } })
      .returning();
    return user;
  }

  async function expectDemoOnly() {
    expect(await db.select({ id: families.id }).from(families)).toEqual([{ id: DEMO_FAMILY_ID }]);
    const emails = await db.select({ email: users.email }).from(users).orderBy(users.email);
    expect(emails.map((u) => u.email)).toEqual(DEMO_ADULTS.map((a) => a.email).sort());
    expect(await memberNames()).toEqual({
      adults: DEMO_ADULTS.map((a) => a.email).sort(),
      kids: DEMO_KIDS.map((k) => k.name).sort(),
    });
  }

  async function memberNames() {
    const rows = await db
      .select({ kind: members.kind, name: members.displayName, email: users.email })
      .from(members)
      .leftJoin(users, eq(users.id, members.userId));
    return {
      adults: rows
        .filter((r) => r.kind === "adult")
        .map((r) => r.email)
        .sort(),
      kids: rows
        .filter((r) => r.kind === "kid")
        .map((r) => r.name)
        .sort(),
    };
  }

  it("seeds nothing when Opal creates her own family while the seed starts", async () => {
    const opalSession = await session();
    const seedSession = await session();

    let commit!: () => void;
    const held = new Promise<void>((resolve) => (commit = resolve));
    let created!: () => void;
    const inserted = new Promise<void>((resolve) => (created = resolve));
    const opalCreates = opalSession.db.transaction(async (tx) => {
      await createFamilyWithOwner(tx, await signIn(tx, OPAL), "Opal's own");
      created();
      await held;
    });
    await inserted;

    const seeding = settle(seedDemoFamily(seedSession.db));
    await waitFor(() => waitsOnLock(seedSession.pid));
    commit();
    await opalCreates;

    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await db.select({ name: families.name }).from(families)).toEqual([
      { name: "Opal's own" },
    ]);
    expect(await db.select({ id: members.id }).from(members)).toHaveLength(1);
    expect(await db.select({ email: users.email }).from(users)).toEqual([{ email: OPAL.email }]);
  });

  it("seeds nothing when Opal, holding her user lock, hasn't inserted her family yet", async () => {
    // Opal holds her user row (lockUser) and waits to read members; the seed waits at its FOR NO
    // KEY UPDATE on every user row until her create commits, then sees her family and refuses.
    const opal = await signIn(db, OPAL);
    const release = await hold("lock table members in access exclusive mode");
    const opalSession = await session();
    const opalCreates = settle(createFamilyWithOwner(opalSession.db, opal, "Opal's own"));
    await waitFor(() => waitsOnLock(opalSession.pid));
    const { seeding } = await seedUntilBlocked();
    await release();

    expect(await opalCreates).toMatchObject({ created: true });
    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await db.select({ name: families.name }).from(families)).toEqual([
      { name: "Opal's own" },
    ]);
  });

  it("doesn't deadlock when Opal first signs in and creates a family during the seed", async () => {
    const release = await hold("lock table families in access exclusive mode");
    const { seeding } = await seedUntilBlocked();
    const opalSession = await session();
    const opalCreates = settle(
      signIn(opalSession.db, OPAL).then((opal) =>
        createFamilyWithOwner(opalSession.db, opal, "Opal's own"),
      ),
    );
    await waitFor(() => waitsOnLock(opalSession.pid));
    await release();

    expect(await seeding).toBe("seeded");
    expect(await opalCreates).toMatchObject({ family: { id: DEMO_FAMILY_ID }, created: false });
    await expectDemoOnly();
  });

  it("refuses, without deadlocking, when Basil first signs in and joins during the seed", async () => {
    const opal = await signIn(db, OPAL);
    const { family } = await admitted(createFamilyWithOwner(db, opal, "Opal's own"));
    const token = (await activeInviteToken(db, family.id))!;
    const release = await hold("lock table families in access exclusive mode");
    const { seeding } = await seedUntilBlocked();
    const basilSession = await session();
    const basilJoins = settle(
      signIn(basilSession.db, BASIL).then((basil) => joinByInvite(basilSession.db, basil, token)),
    );
    await waitFor(() => waitsOnLock(basilSession.pid));
    await release();

    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await basilJoins).toMatchObject({ status: "member", family: { id: family.id } });
    expect(await memberNames()).toEqual({ adults: [OPAL.email, BASIL.email].sort(), kids: [] });
    expect(await db.select({ name: families.name }).from(families)).toEqual([
      { name: "Opal's own" },
    ]);
  });

  it("refuses a non-seed user whose sign-in commits after the seed starts", async () => {
    const ruthSession = await session();
    await ruthSession.client.query("begin");
    await signIn(ruthSession.db, { name: "Ruth", email: "ruth@example.test" });
    const { seeding } = await seedUntilBlocked();
    await ruthSession.client.query("commit");

    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await db.select({ email: users.email }).from(users)).toEqual([
      { email: "ruth@example.test" },
    ]);
    expect(await db.select().from(families)).toEqual([]);
  });

  it("makes a non-seed sign-in wait until the seed has committed", async () => {
    const release = await hold("lock table lists in access exclusive mode");
    const { seeding } = await seedUntilBlocked();
    const order: string[] = [];
    const ruthSession = await session();
    const ruthSignsIn = signIn(ruthSession.db, { name: "Ruth", email: "ruth@example.test" }).then(
      () => order.push("ruth"),
    );
    await waitFor(async () => order.length > 0 || (await waitsOnLock(ruthSession.pid)));
    await release();

    expect(await seeding).toBe("seeded");
    order.push("seed");
    await ruthSignsIn;
    expect(order).toEqual(["seed", "ruth"]);
  });

  it("doesn't deadlock when a kid is added to the demo family during a rerun", async () => {
    await seedDemoFamily(db);
    const [manager] = await db
      .select({ id: members.id })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(users.email, OPAL.email));
    const release = await hold("lock table families in access exclusive mode");
    const { seeding } = await seedUntilBlocked();
    const kidSession = await session();
    const adding = settle(
      addKid(kidSession.db, { id: manager.id, familyId: DEMO_FAMILY_ID, kind: "adult" }, "Moss"),
    );
    await waitFor(() => waitsOnLock(kidSession.pid));
    await release();

    expect(await seeding).toBe("seeded");
    expect(await adding).toMatchObject({ displayName: "Moss" });
    expect(await memberNames()).toEqual({
      adults: DEMO_ADULTS.map((a) => a.email).sort(),
      kids: [...DEMO_KIDS.map((k) => k.name), "Moss"].sort(),
    });
  });
});
