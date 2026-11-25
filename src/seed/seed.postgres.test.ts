// The seed against people signing in, creating, joining and adding kids at the same moment. PGlite
// has a single connection, so this needs a real Postgres server: set TEST_POSTGRES_URL to a role
// that may CREATE DATABASE (CI runs one; see README). Each run migrates a throwaway database and
// drops it afterwards.
//
// To pin an interleaving, a third connection holds a table lock that the seed (or the app) needs
// next, and releases it once everyone is in place. A deadlock would surface as 40P01 after
// PostgreSQL's deadlock_timeout (1s by default) in whichever transaction loses.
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

/** The promise's value, or the error it rejected with, so a test can assert on either. */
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

  /** Takes `lockTable` (a LOCK TABLE statement) in an open transaction; returns its release. */
  async function hold(lockTable: string) {
    const { client } = await session();
    await client.query("begin");
    await client.query(lockTable);
    return () => client.query("commit");
  }

  /** Starts the seed on its own connection; returns its outcome once it is waiting on a lock. */
  async function seedUntilBlocked() {
    const s = await session();
    const seeding = settle(seedDemoFamily(s.db).then(() => "seeded"));
    await waitFor(() => waitsOnLock(s.pid));
    return { seeding };
  }

  /** A first sign-in, as test-mode sign-in writes it: the user row, created or kept. */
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

  /** Who the family rows are: adults by email, kids by name. */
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
    // Opal signs in for the first time and creates her own family: her transaction has inserted
    // both but not committed when the seed begins.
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
    // The seed can't get past its locks while Opal's family is uncommitted ...
    await waitFor(() => waitsOnLock(seedSession.pid));
    commit();
    await opalCreates;

    // ... and once it can, it sees her family and refuses, having written nothing.
    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await db.select({ name: families.name }).from(families)).toEqual([
      { name: "Opal's own" },
    ]);
    expect(await db.select({ id: members.id }).from(members)).toHaveLength(1);
    expect(await db.select({ email: users.email }).from(users)).toEqual([{ email: OPAL.email }]);
  });

  it("seeds nothing when Opal, holding her user lock, hasn't inserted her family yet", async () => {
    // The gap between the app's per-user lock and its first insert. The seed's lock on users has
    // to wait for that user lock, or the seed would later wait on Opal while she waits on it.
    const opal = await signIn(db, OPAL);
    const release = await hold("lock table members in access exclusive mode");
    const opalSession = await session();
    const opalCreates = settle(createFamilyWithOwner(opalSession.db, opal, "Opal's own"));
    await waitFor(() => waitsOnLock(opalSession.pid)); // locked her user, now reading members
    const { seeding } = await seedUntilBlocked();
    await release();

    expect(await opalCreates).toMatchObject({ created: true });
    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await db.select({ name: families.name }).from(families)).toEqual([
      { name: "Opal's own" },
    ]);
  });

  it("doesn't deadlock when Opal first signs in and creates a family during the seed", async () => {
    // The seed is held at its lock on families. Opal signs in for the first time and creates.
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

    // The seed wins; Opal's sign-in waited for it, and her create finds the demo family.
    expect(await seeding).toBe("seeded");
    expect(await opalCreates).toMatchObject({ family: { id: DEMO_FAMILY_ID }, created: false });
    await expectDemoOnly();
  });

  it("refuses, without deadlocking, when Basil first signs in and joins during the seed", async () => {
    // Opal has her own family. Basil signs in and opens its invite link while the seed runs.
    const opal = await signIn(db, OPAL);
    const { family } = await createFamilyWithOwner(db, opal, "Opal's own");
    const token = (await activeInviteToken(db, family.id))!;
    const release = await hold("lock table families in access exclusive mode");
    const { seeding } = await seedUntilBlocked();
    const basilSession = await session();
    const basilJoins = settle(
      signIn(basilSession.db, BASIL).then((basil) => joinByInvite(basilSession.db, basil, token)),
    );
    await waitFor(() => waitsOnLock(basilSession.pid));
    await release();

    // The seed refuses Opal's family and rolls back; Basil's sign-in waited for it, then joined.
    expect(await seeding).toBeInstanceOf(SeedConflictError);
    expect(await basilJoins).toMatchObject({ status: "member", family: { id: family.id } });
    expect(await memberNames()).toEqual({ adults: [OPAL.email, BASIL.email].sort(), kids: [] });
    expect(await db.select({ name: families.name }).from(families)).toEqual([
      { name: "Opal's own" },
    ]);
  });

  it("refuses a non-seed user whose sign-in commits after the seed starts", async () => {
    // Ruth's sign-in has written her row but not committed when the seed begins.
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
    // The seed is past its check and partway through writing when Ruth signs in.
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
    // Ruth is a later user of a seeded database, never part of what the seed checked.
    expect(order).toEqual(["seed", "ruth"]);
  });

  it("refuses, without deadlocking, when a non-seed kid is added to the demo family during a rerun", async () => {
    // Adding a kid inserts into members, then checks the family row (a foreign key). The rerun is
    // held at its lock on families when the kid insert starts.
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

    // Moss's insert holds a write lock on members, so the seed waits for it to commit. Kids have
    // no user row, so only the member rows show the rerun a kid the seed doesn't define.
    expect(await adding).toMatchObject({ displayName: "Moss" });
    expect(await seeding).toBeInstanceOf(SeedConflictError);
    // The rerun refused and wrote nothing: the demo plus Moss.
    expect(await memberNames()).toEqual({
      adults: DEMO_ADULTS.map((a) => a.email).sort(),
      kids: [...DEMO_KIDS.map((k) => k.name), "Moss"].sort(),
    });
  });
});
