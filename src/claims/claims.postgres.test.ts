// Concurrent claims on a real Postgres server. PGlite runs one query at a time, so only a server
// with a pool of connections shows the claims_item_unique race being decided. Set TEST_POSTGRES_URL
// to a role that may CREATE DATABASE (CI runs a postgres service; see README).
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { claims } from "@/db/schema";
import { addAdult, addItem, createFamily } from "@/db/test-fixtures";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { claimItem } from "./store";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

const CLAIMERS = 10;

describe.skipIf(!serverUrl)("claims on a real Postgres server", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: CLAIMERS });
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  it("concurrent claims: exactly one succeeds", async () => {
    const { db, pool } = testDb;
    const familyId = await createFamily(db);
    const owner = await addAdult(db, familyId, "Owen Owner");
    const item = await addItem(db, owner);
    const claimers: AdultMember[] = [];
    for (let i = 0; i < CLAIMERS; i++) {
      const m = await addAdult(db, familyId, `Cousin ${i}`);
      claimers.push({ id: m.id, familyId, kind: "adult" });
    }
    // Open every pooled connection first, so the claims below really run side by side.
    const warm = await Promise.all(claimers.map(() => pool.connect()));
    warm.forEach((client) => client.release());

    const results = await Promise.all(claimers.map((c) => claimItem(db, c, item)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "already_claimed")).toHaveLength(
      CLAIMERS - 1,
    );
    expect(await db.select().from(claims).where(eq(claims.itemId, item))).toHaveLength(1);
  });
});
