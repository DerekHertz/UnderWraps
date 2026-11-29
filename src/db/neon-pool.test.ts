import type { EventEmitter } from "node:events";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No database: `pg` is replaced by a fake pool that answers every query from memory.
const fake = vi.hoisted(() => ({
  pools: [] as unknown[],
  failNextPool: false,
}));

vi.mock("pg", async () => {
  const { EventEmitter } = await import("node:events");
  class FakePool extends EventEmitter {
    constructor(readonly options: unknown) {
      super();
      if (fake.failNextPool) {
        fake.failNextPool = false;
        throw new Error("simulated pool init failure");
      }
      fake.pools.push(this);
    }
    async query() {
      return { rows: [{ ok: 1 }], fields: [], rowCount: 1, command: "SELECT" };
    }
  }
  return { Pool: FakePool, default: { Pool: FakePool } };
});

vi.mock("@vercel/functions", () => ({ attachDatabasePool: () => {} }));

const URL_WITH_SECRETS = "postgres://app_user:s3cret-pw@ep-quiet-host-pooler.example.test/neondb";
const URL_A = "postgres://user_a:pw-a@offline.invalid/a";
const URL_B = "postgres://user_b:pw-b@offline.invalid/b";
// The current key, and the one used before pools were keyed by URL.
const NEON_KEYS = [Symbol.for("gift-app.db.neon-pools"), Symbol.for("gift-app.db.neon")];

function clearSharedPool() {
  for (const key of NEON_KEYS) delete (globalThis as Record<symbol, unknown>)[key];
}

function poolPaths(): string[] {
  return fake.pools.map(
    (pool) =>
      new URL((pool as { options: { connectionString: string } }).options.connectionString)
        .pathname,
  );
}

beforeEach(() => {
  clearSharedPool();
  fake.pools.length = 0;
  fake.failNextPool = false;
  vi.stubEnv("DATABASE_URL", URL_WITH_SECRETS);
  vi.stubEnv("VERCEL_ENV", "");
});

afterEach(() => {
  clearSharedPool();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A fresh copy of `./index`, as Next gives route handlers, pages and the proxy. */
async function freshModule() {
  vi.resetModules();
  return import("./index");
}

describe("getDb on Neon", () => {
  it("shares one pool between separate copies of the module", async () => {
    const routeHandlerCopy = await freshModule();
    const pageCopy = await freshModule();
    expect(routeHandlerCopy).not.toBe(pageCopy);

    const [a, b] = await Promise.all([routeHandlerCopy.getDb(), pageCopy.getDb()]);

    expect(fake.pools).toHaveLength(1);
    expect(a).toBe(b);
  });

  it("keeps a released connection open between taps (#75)", async () => {
    const { getDb } = await freshModule();
    await getDb();

    const [pool] = fake.pools as { options: { idleTimeoutMillis: number } }[];
    // A few seconds' pause on a list must not cost a new connection to Neon.
    expect(pool.options.idleTimeoutMillis).toBeGreaterThanOrEqual(30_000);
  });

  it("gives each DATABASE_URL its own pool, across module copies", async () => {
    vi.stubEnv("DATABASE_URL", URL_A);
    const copyA = await freshModule();
    await copyA.getDb();
    vi.stubEnv("DATABASE_URL", URL_B);
    const copyB = await freshModule();
    await copyB.getDb();

    expect(poolPaths()).toEqual(["/a", "/b"]);
  });

  it("follows DATABASE_URL changes within one module copy and reuses pools per URL", async () => {
    const { getDb } = await freshModule();
    vi.stubEnv("DATABASE_URL", URL_A);
    const a = await getDb();
    vi.stubEnv("DATABASE_URL", URL_B);
    const b = await getDb();
    vi.stubEnv("DATABASE_URL", URL_A);
    const backToA = await getDb();

    expect(a).not.toBe(b);
    expect(backToA).toBe(a);
    expect(poolPaths()).toEqual(["/a", "/b"]);
  });

  it("drops only the failed URL's entry, so other URLs keep their pool", async () => {
    vi.stubEnv("DATABASE_URL", URL_A);
    const { getDb } = await freshModule();
    const a = await getDb();
    vi.stubEnv("DATABASE_URL", URL_B);
    fake.failNextPool = true;
    await expect(getDb()).rejects.toThrow(/simulated pool init failure/);
    const b = await getDb();
    vi.stubEnv("DATABASE_URL", URL_A);

    expect(await getDb()).toBe(a);
    expect(b).not.toBe(a);
    expect(poolPaths()).toEqual(["/a", "/b"]);
  });

  it("retries after a failed init", async () => {
    fake.failNextPool = true;
    const first = await freshModule();
    await expect(first.getDb()).rejects.toThrow(/simulated pool init failure/);

    const second = await freshModule();
    const db = await second.getDb();
    expect(fake.pools).toHaveLength(1);
    expect(await first.getDb()).toBe(db);
  });

  it("survives an idle client error and keeps serving", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { getDb } = await freshModule();
    const db = await getDb();
    const pool = fake.pools[0] as EventEmitter;

    // What pg-pool does when an idle client's connection drops: it evicts the client, then emits.
    const idleError = Object.assign(
      new Error("Connection terminated unexpectedly: ep-quiet-host-pooler.example.test"),
      { code: "57P01" },
    );
    expect(() => pool.emit("error", idleError)).not.toThrow();

    expect(await db.execute(sql`select 1 as ok`)).toMatchObject({ rows: [{ ok: 1 }] });
    expect(logged).toHaveBeenCalledTimes(1);
    const message = logged.mock.calls.flat().map(String).join(" ");
    expect(message).toContain("57P01");
    expect(message).not.toMatch(/ep-quiet-host|example\.test|s3cret|app_user|postgres:\/\//);
  });
});
