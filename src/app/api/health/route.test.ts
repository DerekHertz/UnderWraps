import { EventEmitter } from "node:events";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import {
  EXPECTED_MIGRATION,
  EXPECTED_MIGRATION_COUNT,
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

/** The route's answer if it settles within `ms` of (fake) time, else "pending". */
async function answerWithin(request: Promise<Response>, ms: number) {
  let settled: Response | undefined;
  void request.then((r) => (settled = r));
  await vi.advanceTimersByTimeAsync(ms);
  if (!settled) return "pending";
  return { status: settled.status, body: await settled.json() };
}

const DOWN = { status: 503, body: { ok: false, db: "down", schema: "unknown" } };
const OK = { status: 200, body: { ok: true, db: "up", schema: "match" } };

describe("GET /api/health with a database that doesn't answer", () => {
  /** getDb that hangs until `release` is called, then opens the test database. */
  function stalledDb() {
    let release!: () => void;
    const opened = new Promise<PgliteDb>((resolve) => (release = () => resolve(db)));
    vi.mocked(getDb).mockImplementation(() => opened);
    return { release };
  }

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
});

/**
 * What the fake Postgres connections do, in order: each connect and each query takes the next
 * step, and "ok" once the list runs out. A hung query rejects only when its connection is ended,
 * as pg's does when the socket is destroyed.
 */
const plan: {
  connect: ("ok" | "reject")[];
  query: ("ok" | "reject" | "hang")[];
  /** "throw": the next end() throws, as a socket that fails to close might. */
  end: ("ok" | "throw")[];
} = {
  connect: [],
  query: [],
  end: [],
};
const clients: FakeClient[] = [];

/** A stand-in for pg's Client, enough for pg-pool: no network. */
class FakeClient extends EventEmitter {
  _queryable = true;
  _ending = false;
  ended = false;
  private hung: ((error: Error) => void)[] = [];
  constructor() {
    super();
    clients.push(this);
  }
  connect(callback: (error?: Error) => void) {
    const step = plan.connect.shift() ?? "ok";
    process.nextTick(() => callback(step === "ok" ? undefined : new Error("connect refused")));
  }
  query(config: string | { text: string }, ...rest: unknown[]) {
    const callback = rest.find((arg) => typeof arg === "function") as
      ((error?: unknown, value?: unknown) => void) | undefined;
    const result = this.answer(typeof config === "string" ? config : config.text);
    if (!callback) return result;
    // pool.query() passes a callback, as pg's Client takes one.
    result.then(
      (value) => callback(undefined, value),
      (error) => callback(error),
    );
  }
  private answer(text: string) {
    const step = plan.query.shift() ?? "ok";
    if (step === "reject") return Promise.reject(new Error("query failed"));
    if (step === "hang") return new Promise((_resolve, reject) => this.hung.push(reject));
    const rows = text.includes("__drizzle_migrations")
      ? [{ latest: String(EXPECTED_MIGRATION), applied: String(EXPECTED_MIGRATION_COUNT) }]
      : [];
    return Promise.resolve({ rows, fields: [], command: "SELECT", rowCount: rows.length });
  }
  end(callback?: () => void) {
    if (plan.end.shift() === "throw") throw new Error("end failed");
    this._ending = true;
    this.ended = true;
    for (const reject of this.hung.splice(0)) reject(new Error("Connection terminated"));
    process.nextTick(() => callback?.());
    return Promise.resolve();
  }
}

describe("GET /api/health on a pg pool", () => {
  let pool: Pool;

  beforeEach(() => {
    plan.connect = [];
    plan.query = [];
    plan.end = [];
    clients.length = 0;
    pool = new Pool({ Client: FakeClient as never, max: 2 });
    const poolDb = drizzle({ client: pool });
    vi.mocked(getDb).mockImplementation(async () => poolDb as never);
  });
  afterEach(() => {
    void pool.end();
  });

  /** Connections the pool has handed out and not had back. */
  const checkedOut = () => pool.totalCount - pool.idleCount;

  it("reads the pool's free capacity from counts the app's own pg Pool has", async () => {
    // The check reads these before connecting; the app's pool is a pg Pool built from
    // neonPoolConfig. Constructing one opens no connection.
    const { neonPoolConfig } = await import("@/db");
    const appPool = new Pool(neonPoolConfig("postgres://u:p@127.0.0.1:1/none"));
    try {
      for (const count of [appPool.totalCount, appPool.idleCount, appPool.waitingCount]) {
        expect(count).toBe(0);
      }
      expect((appPool as unknown as { options: { max: number } }).options.max).toBe(10);
    } finally {
      await appPool.end();
    }
  });

  it("answers ok and returns its connection to the pool", async () => {
    const { GET } = await import("./route");
    const response = await GET();
    expect({ status: response.status, body: await response.json() }).toEqual(OK);
    expect(checkedOut()).toBe(0);
  });

  it("answers 503 down at the deadline for a query that never settles, and destroys its connection", async () => {
    // Review of #108 (round 2): the timed-out query's connection stayed checked out.
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    plan.query = ["hang", "hang", "hang"];
    const { GET } = await import("./route");
    const request = GET();
    expect(await answerWithin(request, HEALTH_DEADLINE_MS - 1)).toBe("pending");
    expect(await answerWithin(request, 1)).toEqual(DOWN);
    expect(checkedOut()).toBe(0);
    expect(pool.totalCount).toBe(0);
    expect(clients.length).toBeGreaterThan(0);
    expect(clients.every((client) => client.ended)).toBe(true);
  });

  it("leaves the pool fully available after two failed connects and two failed queries", async () => {
    // Review of #108 (round 2): two rejected BEGINs left both slots of a 2-slot pool checked out.
    vi.useFakeTimers({ toFake: ["Date"] });
    const { GET } = await import("./route");
    const next = async () => {
      vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
      const response = await GET();
      return { status: response.status, body: await response.json() };
    };
    plan.connect = ["reject", "reject"];
    expect(await next()).toEqual(DOWN);
    expect(await next()).toEqual(DOWN);
    expect(checkedOut()).toBe(0);
    plan.query = ["reject", "reject"];
    expect(await next()).toEqual(DOWN);
    expect(await next()).toEqual(DOWN);
    expect(checkedOut()).toBe(0);
    expect(await next()).toEqual(OK);
    expect(checkedOut()).toBe(0);
  });

  /** Records the arguments of every release() call on a client the check checks out. */
  function recordReleases() {
    const releases: unknown[][] = [];
    const connect = pool.connect.bind(pool) as () => Promise<{
      release: (...a: unknown[]) => void;
    }>;
    const spy = vi.spyOn(pool, "connect").mockImplementation((async () => {
      const client = await connect();
      const release = client.release;
      client.release = (...args: unknown[]) => {
        releases.push(args);
        return release(...args);
      };
      return client;
    }) as never);
    return { releases, spy };
  }

  it("calls a plain release() once after a good query, and answers down if it throws", async () => {
    // Review of #108 (round 3): when release() threw, a second release(true) followed. pg-pool 3.14
    // marks a client released before doing anything else, so that second call can only throw
    // "already released". Here a 'release' listener throws inside pg's own release, before the
    // client is back with the pool: pg keeps that slot checked out, and no later call can free it.
    const { releases } = recordReleases();
    pool.once("release", () => {
      throw new Error("release listener failed");
    });
    const { GET } = await import("./route");
    const response = await GET();
    expect({ status: response.status, body: await response.json() }).toEqual(DOWN);
    expect(releases).toEqual([[]]);
    expect(checkedOut()).toBe(1); // pg's behavior, shown: the slot stays out.
  });

  it("destroys a failed check's client with one release(true), which frees the slot even if it throws", async () => {
    // pg-pool 3.14's release(true) drops the client from the pool before it calls client.end(), so
    // an end() that throws still leaves the slot free. That is why every non-success path destroys.
    const { releases } = recordReleases();
    vi.useFakeTimers({ toFake: ["Date"] });
    plan.query = ["reject"];
    plan.end = ["throw"];
    const { GET } = await import("./route");
    const first = await GET();
    expect({ status: first.status, body: await first.json() }).toEqual(DOWN);
    expect(releases).toEqual([[true]]);
    expect(checkedOut()).toBe(0);
    expect(pool.totalCount).toBe(0);
    vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
    const second = await GET();
    expect({ status: second.status, body: await second.json() }).toEqual(OK);
    expect(releases).toEqual([[true], []]);
    expect(checkedOut()).toBe(0);
  });

  it("answers down at once without connecting when the pool has no free client, and never delays a queued query", async () => {
    // Review of #108 (round 3): with the pool full, the health check's connect() queued behind (or
    // took the last slot ahead of) the app's own queries.
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const busy = [await pool.connect(), await pool.connect()];
    expect(pool.totalCount).toBe(2);
    const connect = vi.spyOn(pool, "connect");
    const { GET } = await import("./route");
    expect(await answerWithin(GET(), 0)).toEqual(DOWN);
    expect(connect).not.toHaveBeenCalled();

    // An ordinary query queues for a client; health, asked again, still doesn't connect.
    const queued = pool.query("select 1");
    expect(pool.waitingCount).toBe(1);
    connect.mockClear();
    vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
    expect(await answerWithin(GET(), 0)).toEqual(DOWN);
    expect(connect).not.toHaveBeenCalled();
    expect(pool.waitingCount).toBe(1);

    // The first client freed goes to the queued query.
    busy[0].release();
    await expect(queued).resolves.toMatchObject({ command: "SELECT" });
    busy[1].release();
    expect(checkedOut()).toBe(0);
  });

  it("starts a fresh check after one timed out, and that check can answer ok", async () => {
    // Review of #108 (round 2): with the connection destroyed at the deadline, nothing is left
    // running, so the next window checks again instead of answering down.
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    plan.query = ["hang", "hang", "hang"];
    const { GET } = await import("./route");
    expect(await answerWithin(GET(), HEALTH_DEADLINE_MS)).toEqual(DOWN);
    plan.query = [];
    vi.setSystemTime(Date.now() + HEALTH_REUSE_MS);
    expect(await answerWithin(GET(), HEALTH_DEADLINE_MS)).toEqual(OK);
    expect(getDb).toHaveBeenCalledTimes(2);
    expect(checkedOut()).toBe(0);
  });
});
