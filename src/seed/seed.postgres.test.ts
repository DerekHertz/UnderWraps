// The seed against a person creating a family at the same moment. PGlite has a single connection,
// so this needs a real Postgres server: set TEST_POSTGRES_URL to a role that may CREATE DATABASE
// (CI runs one; see README). Each run migrates a throwaway database and drops it afterwards.
import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { families, members, users } from "@/db/schema";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { createFamilyWithOwner } from "@/family/store";
import { DEMO_ADULTS } from "./data";
import { SeedConflictError, seedDemoFamily } from "./seed";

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

  async function session() {
    const client = await testDb.connect();
    const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
    return { pid, db: drizzle({ client }) as Db };
  }

  async function waitsOnLock(pid: number) {
    const { rows } = await testDb.pool.query<{ wait_event_type: string | null }>(
      "select wait_event_type from pg_stat_activity where pid = $1",
      [pid],
    );
    return rows[0]?.wait_event_type === "Lock";
  }

  it("seeds nothing when Opal creates her own family while the seed starts", async () => {
    // Opal signed in (a seed address, so the database is still demo-only) and is creating her
    // own family: her transaction has inserted it but not committed when the seed begins.
    const [opal] = await db
      .insert(users)
      .values({ name: "Opal", email: DEMO_ADULTS[0].email })
      .returning();
    const opalSession = await session();
    const seedSession = await session();

    let commit!: () => void;
    const held = new Promise<void>((resolve) => (commit = resolve));
    let created!: () => void;
    const inserted = new Promise<void>((resolve) => (created = resolve));
    const opalCreates = opalSession.db.transaction(async (tx) => {
      await createFamilyWithOwner(tx, opal, "Opal's own");
      created();
      await held;
    });
    await inserted;

    const seeding = seedDemoFamily(seedSession.db).then(
      () => "seeded",
      (error: unknown) => error,
    );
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
    expect(await db.select({ email: users.email }).from(users)).toEqual([
      { email: DEMO_ADULTS[0].email },
    ]);
  });
});
