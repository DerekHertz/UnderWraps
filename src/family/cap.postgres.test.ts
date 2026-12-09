// The family cap under concurrency (DER-89). PGlite has a single connection, so this needs a real
// Postgres server: set TEST_POSTGRES_URL to a role that may CREATE DATABASE (CI runs one; see
// README). Each test migrates a throwaway database and drops it afterwards.
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { afterEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { families, members, users, waitlistEntries } from "@/db/schema";
import { createTestDatabase, waitFor, type TestDatabase } from "@/db/test-postgres";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  type CreateFamilyResult,
  type FamilyUser,
} from "./store";
import { admitted } from "./test-create";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

const CAP = 3;
const PEOPLE = 40;

describe.skipIf(!serverUrl)("the family cap on a real Postgres server", { timeout: 60_000 }, () => {
  let testDb: TestDatabase | undefined;

  afterEach(async () => {
    await testDb?.drop();
    testDb = undefined;
  });

  async function fresh() {
    // One connection per create, so all of them are in flight at once.
    testDb = await createTestDatabase(serverUrl!, { poolMax: PEOPLE + 2 });
    return testDb.db;
  }

  async function people(db: Db, n: number): Promise<FamilyUser[]> {
    return db
      .insert(users)
      .values(
        Array.from({ length: n }, (_, i) => ({
          name: `Person ${i}`,
          email: `${crypto.randomUUID()}@example.test`,
        })),
      )
      .returning();
  }

  async function rows(db: Db, table: typeof families | typeof members | typeof waitlistEntries) {
    const [{ n }] = await db.select({ n: count() }).from(table);
    return n;
  }

  const createAll = (db: Db, everyone: FamilyUser[]) =>
    Promise.all(everyone.map((p) => createFamilyWithOwner(db, p, `The ${p.name}s`, { cap: CAP })));

  const admittedIds = (results: CreateFamilyResult[]) =>
    results.flatMap((r) => (r.status === "admitted" ? [r.family.id] : []));

  for (const round of [1, 2, 3]) {
    it(`${PEOPLE} concurrent creates make exactly ${CAP} families (round ${round})`, async () => {
      const db = await fresh();
      const everyone = await people(db, PEOPLE);

      const first = await createAll(db, everyone);
      expect(admittedIds(first)).toHaveLength(CAP);
      expect(first.filter((r) => r.status === "waitlisted")).toHaveLength(PEOPLE - CAP);
      expect(await rows(db, families)).toBe(CAP);
      expect(await rows(db, members)).toBe(CAP);
      expect(await rows(db, waitlistEntries)).toBe(PEOPLE - CAP);

      // Everyone submits again, at once: the same three families, and no new entries.
      const second = await createAll(db, everyone);
      expect(new Set(admittedIds(second))).toEqual(new Set(admittedIds(first)));
      expect(second.filter((r) => r.status === "admitted" && r.created)).toHaveLength(0);
      expect(await rows(db, families)).toBe(CAP);
      expect(await rows(db, waitlistEntries)).toBe(PEOPLE - CAP);
    });
  }

  it("counts at READ COMMITTED, even where the database defaults to REPEATABLE READ", async () => {
    // At REPEATABLE READ the snapshot comes from the transaction's first statement, before the cap
    // lock, so two creates could both count CAP - 1 families and both insert.
    const db = await fresh();
    const [ann] = await people(db, 1);
    const [{ name }] = (
      await testDb!.pool.query<{ name: string }>("select current_database() as name")
    ).rows;
    await testDb!.pool.query(
      `alter database "${name}" set default_transaction_isolation = 'repeatable read'`,
    );

    const client = await testDb!.connect();
    expect((await client.query("show transaction_isolation")).rows[0]).toEqual({
      transaction_isolation: "repeatable read",
    });
    const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
    let seen: string | undefined;
    (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
      const result = await query(...args);
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
      if (seen === undefined && text && /pg_advisory_xact_lock/.test(text)) {
        const shown = (await query("show transaction_isolation")) as {
          rows: { transaction_isolation: string }[];
        };
        seen = shown.rows[0].transaction_isolation;
      }
      return result;
    };

    const result = await createFamilyWithOwner(drizzle({ client }) as unknown as Db, ann, "Ann", {
      cap: CAP,
    });
    expect(result).toMatchObject({ status: "admitted", created: true });
    expect(seen).toBe("read committed");
  });

  it("never makes a joiner wait on the cap lock", async () => {
    const db = await fresh();
    const [ann, ben, late] = await people(db, 3);
    const { family } = await admitted(createFamilyWithOwner(db, ann, "Whitfield", { cap: 1 }));
    const token = (await activeInviteToken(db, family.id))!;

    // Late's create holds the cap lock; Ben's join finishes meanwhile.
    const holder = await testDb!.paused(/pg_advisory_xact_lock/);
    const creating = createFamilyWithOwner(holder.db, late, "Late", { cap: 1 });
    await holder.reached;
    expect(await joinByInvite(db, ben, token)).toEqual({ status: "member", family });
    holder.release();
    expect(await creating).toEqual({ status: "waitlisted" });
  });

  it("makes a second create wait for the first's commit, then count its family", async () => {
    const db = await fresh();
    const [ann, ben] = await people(db, 2);
    const holder = await testDb!.paused(/insert into "invites"/);
    const annCreates = createFamilyWithOwner(holder.db, ann, "Ann", { cap: 1 });
    await holder.reached;

    const benCreates = createFamilyWithOwner(db, ben, "Ben", { cap: 1 });
    await waitFor(async () => {
      const { rows: waiting } = await testDb!.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`,
      );
      return waiting[0].n === 1;
    });
    holder.release();

    expect(await annCreates).toMatchObject({ status: "admitted", created: true });
    expect(await benCreates).toEqual({ status: "waitlisted" });
    expect(await db.select({ id: waitlistEntries.userId }).from(waitlistEntries)).toEqual([
      { id: ben.id },
    ]);
    expect(await db.select({ n: count() }).from(families).where(eq(families.name, "Ben"))).toEqual([
      { n: 0 },
    ]);
  });
});
