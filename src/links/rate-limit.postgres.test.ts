// The link preview's rate limit under real concurrency: PGlite has one connection, so only a real
// Postgres server can race many hits at once. Set TEST_POSTGRES_URL (see README); CI always does.
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkImportCounters, linkPreviewCounters, users } from "@/db/schema";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { reserveImport, takeHit } from "./rate-limit";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

describe.skipIf(!serverUrl)("takeHit on a real Postgres server", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 10 });
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  async function newUser() {
    const [user] = await testDb.db
      .insert(users)
      .values({ email: `${crypto.randomUUID()}@example.test` })
      .returning();
    return user.id;
  }

  const counters = (userId: string) =>
    testDb.db.select().from(linkPreviewCounters).where(eq(linkPreviewCounters.userId, userId));

  it("admits exactly `limit` of many concurrent hits", async () => {
    const ann = await newUser();
    const limit = { limit: 30, windowMs: 10 * 60_000 };
    const results = await Promise.all(
      Array.from({ length: 50 }, () => takeHit(testDb.db, ann, limit)),
    );
    expect(results.filter(Boolean)).toHaveLength(30);
    expect((await counters(ann))[0].hits).toBe(50);
  });

  it("loses no count when a request that started first lands after the window moved on", async () => {
    const ben = await newUser();
    const limit = { limit: 30, windowMs: 1_000 };
    await takeHit(testDb.db, ben, limit);
    // A slow request: its transaction (and so its now()) starts inside the first window...
    await testDb.db.transaction(async (slow) => {
      await slow.execute(sql`select now()`);
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      // ...a fast one on another connection finds that window over and opens the next...
      expect(await takeHit(testDb.db, ben, limit)).toBe(true);
      // ...then the slow one lands, stamped before the new window began. It still counts.
      expect(await takeHit(slow, ben, limit)).toBe(true);
    });
    const rows = await counters(ben);
    expect(rows).toHaveLength(1);
    expect(rows[0].hits).toBe(2);
  });

  it("starts again in place once the window has run out", async () => {
    const cal = await newUser();
    const limit = { limit: 2, windowMs: 60_000 };
    for (const expected of [true, true, false]) {
      expect(await takeHit(testDb.db, cal, limit)).toBe(expected);
    }
    await testDb.db
      .update(linkPreviewCounters)
      .set({ windowStart: sql`now() - interval '61 seconds'` })
      .where(eq(linkPreviewCounters.userId, cal));
    expect(await takeHit(testDb.db, cal, limit)).toBe(true);
    expect((await counters(cal)).map((r) => r.hits)).toEqual([1]);
  });

  it("reserves import batches all or nothing under concurrency: exactly what fits gets in", async () => {
    const eve = await newUser();
    const limit = { limit: 100, windowMs: 60 * 60_000 };
    const results = await Promise.all(
      Array.from({ length: 12 }, () => reserveImport(testDb.db, eve, 25, limit)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(4);
    for (const refused of results.filter((r) => !r.ok)) {
      expect(refused).toMatchObject({ ok: false, left: 0 });
    }
    const [row] = await testDb.db
      .select()
      .from(linkImportCounters)
      .where(eq(linkImportCounters.userId, eve));
    expect(row.hits).toBe(100);
    // Single-link previews are untouched.
    expect(await takeHit(testDb.db, eve)).toBe(true);
  });

  it("reserves in a new window when the import waited past the end of the full one", async () => {
    const fay = await newUser();
    const limit = { limit: 3, windowMs: 1_000 };
    expect(await reserveImport(testDb.db, fay, 3, limit)).toEqual({ ok: true });
    // An import's transaction starts inside the full window, then waits (for its list's lock)...
    await testDb.db.transaction(async (slow) => {
      await slow.execute(sql`select now()`);
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      // ...until the window has run out. By the clock now, it has.
      expect(await reserveImport(slow, fay, 1, limit)).toEqual({ ok: true });
    });
    const [row] = await testDb.db
      .select()
      .from(linkImportCounters)
      .where(eq(linkImportCounters.userId, fay));
    expect(row.hits).toBe(1);
  });

  it("counts a refused import's wait from now, not from when its transaction began", async () => {
    const gus = await newUser();
    // Just over a minute, so 1.2 seconds of waiting decides between "2 minutes" and "1 minute".
    const limit = { limit: 3, windowMs: 60_600 };
    expect(await reserveImport(testDb.db, gus, 3, limit)).toEqual({ ok: true });
    await testDb.db.transaction(async (slow) => {
      await slow.execute(sql`select now()`);
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      expect(await reserveImport(slow, gus, 1, limit)).toEqual({
        ok: false,
        left: 0,
        retryInMinutes: 1,
      });
    });
  });

  it("goes when its user is deleted", async () => {
    const dee = await newUser();
    await takeHit(testDb.db, dee);
    await testDb.db.delete(users).where(eq(users.id, dee));
    expect(await counters(dee)).toEqual([]);
  });
});
