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
const NEON_KEY = Symbol.for("gift-app.db.neon");

function clearSharedPool() {
  delete (globalThis as Record<symbol, unknown>)[NEON_KEY];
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
