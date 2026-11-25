// Test sign-in against a concurrent account link. PGlite has a single connection, so this needs a
// real Postgres server: TEST_POSTGRES_URL, as in src/family/family.postgres.test.ts.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessions, users } from "@/db/schema";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { LinkedAccountError, createTestSession } from "./test-mode";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

describe.skipIf(!serverUrl)("test sessions on a real Postgres server", () => {
  let testDb: TestDatabase;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!);
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  it("waits for an in-flight account link, then issues no session", async () => {
    const { db, pool } = testDb;
    const [user] = await db
      .insert(users)
      .values({ name: "Ruth", email: `${crypto.randomUUID()}@example.test` })
      .returning();

    // Another connection is linking a Google account to this user: inserted, not committed.
    const link = await testDb.connect();
    await link.query("begin");
    await link.query(
      "insert into accounts (user_id, type, provider, provider_account_id) values ($1, 'oidc', 'google', '1234567890')",
      [user.id],
    );
    const pid = (await link.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;

    let settled = false;
    const issued = createTestSession(db, user.id, new Date(Date.now() + 60_000)).then(
      () => "issued",
      (error: unknown) => (error instanceof LinkedAccountError ? "refused" : String(error)),
    );
    void issued.finally(() => (settled = true));
    // The session's row lock waits on the link's key-share lock on the same user row.
    const deadline = Date.now() + 5000;
    for (;;) {
      const { rows } = await pool.query<{ n: number }>(
        "select count(*)::int as n from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))",
        [pid],
      );
      if (settled || rows[0].n > 0) break;
      if (Date.now() > deadline) throw new Error("session creation never waited on the link");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await link.query("commit");

    expect(await issued).toBe("refused");
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);
  });
});
