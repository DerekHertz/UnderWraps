// The link preview's rate limit under real concurrency: PGlite has one connection, so only a real
// Postgres server can race many hits at once. Set TEST_POSTGRES_URL (see README); CI always does.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { takeHit } from "./rate-limit";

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

  it("admits exactly `limit` of many concurrent hits", async () => {
    const now = new Date("2026-11-25T12:00:00Z");
    const limit = { limit: 30, windowMs: 10 * 60_000 };
    const results = await Promise.all(
      Array.from({ length: 50 }, () => takeHit(testDb.db, "link-preview:ann", limit, now)),
    );
    expect(results.filter(Boolean)).toHaveLength(30);
  });
});
