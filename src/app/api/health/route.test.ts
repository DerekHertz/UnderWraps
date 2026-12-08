import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import {
  EXPECTED_MIGRATION,
  HEALTH_ABANDON_MS,
  HEALTH_DEADLINE_MS,
  HEALTH_REUSE_MS,
} from "@/db/health";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import journal from "../../../../drizzle/meta/_journal.json";

// The route as a request reaches it, on a fresh, fully migrated PGlite database whose migrations
// table each test edits to stand for a database behind or ahead of this build.
vi.mock("@/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/db")>()),
  getDb: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

let db: PgliteDb;
const CREDENTIALS = "postgres://family_admin:hunter2@db.internal.example:5432/gifts";

beforeEach(async () => {
  db ??= await createTestDb();
  vi.mocked(getDb)
    .mockReset()
    .mockImplementation(async () => db);
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Each test starts past the previous test's reuse window, with the route's module state fresh.
  vi.resetModules();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  // Back to the fully migrated state: one row per journal entry.
  await db.execute(sql`delete from drizzle.__drizzle_migrations`);
  for (const entry of journal.entries) {
    await db.execute(
      sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('restored', ${entry.when})`,
    );
  }
});
afterAll(() => db.$client.close());

async function get() {
  const { GET } = await import("./route");
  const response = await GET();
  return { response, body: await response.json() };
}

describe("GET /api/health", () => {
  it("expects the journal's newest migration", () => {
    expect(EXPECTED_MIGRATION).toBe(journal.entries.at(-1)!.when);
  });

  it("is 200 with the database up and its schema matching this build, never cached", async () => {
    const { response, body } = await get();
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, db: "up", schema: "match" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("is 503 'behind' when this build's newest migration is not applied", async () => {
    await db.execute(
      sql`delete from drizzle.__drizzle_migrations where created_at = ${EXPECTED_MIGRATION}`,
    );
    const { response, body } = await get();
    expect(response.status).toBe(503);
    expect(body).toEqual({ ok: false, db: "up", schema: "behind" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("is 503 'ahead' when a newer build has migrated the database", async () => {
    await db.execute(
      sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('newer', ${EXPECTED_MIGRATION + 1})`,
    );
    const { response, body } = await get();
    expect(response.status).toBe(503);
    expect(body).toEqual({ ok: false, db: "up", schema: "ahead" });
  });

  it("is 503 'missing' when the database has no migrations recorded", async () => {
    const empty = await createTestDb();
    try {
      await empty.execute(sql`drop schema drizzle cascade`);
      vi.mocked(getDb).mockImplementation(async () => empty);
      const { response, body } = await get();
      expect(response.status).toBe(503);
      expect(body).toEqual({ ok: false, db: "up", schema: "missing" });
    } finally {
      await empty.$client.close();
    }
  });

  it("is 503 'down' when the database can't be opened or can't answer", async () => {
    const closed = await createTestDb();
    await closed.$client.close();
    const failures: (() => Promise<PgliteDb>)[] = [
      async () => {
        throw Object.assign(new Error(`connect ECONNREFUSED ${CREDENTIALS}`), {
          code: "ECONNREFUSED",
        });
      },
      async () => closed,
    ];
    for (const failure of failures) {
      vi.resetModules();
      vi.mocked(getDb).mockImplementation(failure);
      const { response, body } = await get();
      expect(response.status).toBe(503);
      expect(body).toEqual({ ok: false, db: "down", schema: "unknown" });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("leaks no driver message, credentials, migration ids or data, in the body or the logs", async () => {
    vi.mocked(getDb).mockImplementation(async () => {
      throw Object.assign(new Error(`password authentication failed: ${CREDENTIALS}`), {
        code: "28P01",
        cause: new Error(CREDENTIALS),
      });
    });
    const { GET } = await import("./route");
    const text = await (await GET()).text();
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["db", "ok", "schema"]);
    const logged = vi.mocked(console.error).mock.calls.flat().join("\n");
    for (const secret of ["hunter2", "family_admin", "db.internal", "password", "ECONNREFUSED"]) {
      expect(text).not.toContain(secret);
      expect(logged).not.toContain(secret);
    }
    // A healthy answer holds no migration tag, timestamp, version or count either.
    vi.resetModules();
    vi.mocked(getDb).mockImplementation(async () => db);
    const healthy = await (await (await import("./route")).GET()).text();
    expect(healthy).toBe(JSON.stringify({ ok: true, db: "up", schema: "match" }));
    for (const id of [String(EXPECTED_MIGRATION), journal.entries.at(-1)!.tag]) {
      expect(healthy).not.toContain(id);
    }
  });

  it("shares one database check across requests within the reuse window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { GET } = await import("./route");
    await Promise.all([GET(), GET(), GET()]);
    await GET();
    expect(getDb).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
    await GET();
    expect(getDb).toHaveBeenCalledTimes(2);
  });

  it("is 503 'behind' when a migration sharing the newest `when` was never applied", async () => {
    // Review of #108: drizzle skips a journal entry whose `when` equals the newest applied one, and
    // comparing max(created_at) alone still said "match". Here the newest row stands for the first
    // of two entries with the same `when`; the second has no row.
    const [previous] = journal.entries.slice(-2);
    await db.execute(
      sql`delete from drizzle.__drizzle_migrations where created_at = ${EXPECTED_MIGRATION}`,
    );
    await db.execute(
      sql`update drizzle.__drizzle_migrations set created_at = ${EXPECTED_MIGRATION} where created_at = ${previous.when}`,
    );
    const { response, body } = await get();
    expect(response.status).toBe(503);
    expect(body).toEqual({ ok: false, db: "up", schema: "behind" });
  });

  it("is 503 'ahead' when more migrations are recorded than this build has", async () => {
    await db.execute(
      sql`insert into drizzle.__drizzle_migrations (hash, created_at) values ('same-when', ${EXPECTED_MIGRATION})`,
    );
    const { response, body } = await get();
    expect(response.status).toBe(503);
    expect(body).toEqual({ ok: false, db: "up", schema: "ahead" });
  });
});

describe("GET /api/health with a database that doesn't answer", () => {
  /** getDb that hangs until `release` is called, then opens the test database. */
  function stalledDb() {
    let release!: () => void;
    const opened = new Promise<PgliteDb>((resolve) => (release = () => resolve(db)));
    vi.mocked(getDb).mockImplementation(() => opened);
    return { release };
  }

  /** The route's answer if it settles within `ms` of (fake) time, else "pending". */
  async function answerWithin(request: Promise<Response>, ms: number) {
    let settled: Response | undefined;
    void request.then((r) => (settled = r));
    await vi.advanceTimersByTimeAsync(ms);
    if (!settled) return "pending";
    return { status: settled.status, body: await settled.json() };
  }

  const DOWN = { status: 503, body: { ok: false, db: "down", schema: "unknown" } };

  it("answers 503 down at the deadline, with one query shared by concurrent requests", async () => {
    // Review of #108: a stalled query hung the request, and each new window started another.
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    stalledDb();
    const { GET } = await import("./route");
    const requests = [GET(), GET(), GET()];
    expect(await answerWithin(requests[0], HEALTH_DEADLINE_MS - 1)).toBe("pending");
    for (const request of requests) expect(await answerWithin(request, 1)).toEqual(DOWN);
    expect(getDb).toHaveBeenCalledTimes(1);
  });

  it("starts no second query while the first is stuck, and answers at once", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const stalled = stalledDb();
    const { GET } = await import("./route");
    expect(await answerWithin(GET(), HEALTH_DEADLINE_MS)).toEqual(DOWN);
    vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
    // Not left waiting on the old check: the answer comes without any time passing.
    expect(await answerWithin(GET(), 0)).toEqual(DOWN);
    expect(getDb).toHaveBeenCalledTimes(1);

    // Once the stuck check settles, the next window checks again and finds the database up.
    stalled.release();
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(async () => {
      vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
      const answer = await answerWithin(GET(), HEALTH_DEADLINE_MS);
      expect(answer).toEqual({ status: 200, body: { ok: true, db: "up", schema: "match" } });
    });
    expect(getDb).toHaveBeenCalledTimes(2);
  });

  it("gives up on a check that never settles after HEALTH_ABANDON_MS", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    stalledDb();
    const { GET } = await import("./route");
    expect(await answerWithin(GET(), HEALTH_DEADLINE_MS)).toEqual(DOWN);
    vi.setSystemTime(Date.now() + HEALTH_ABANDON_MS);
    expect(await answerWithin(GET(), HEALTH_DEADLINE_MS)).toEqual(DOWN);
    expect(getDb).toHaveBeenCalledTimes(2);
  });
});
