// Throwaway database on a real Postgres server, for the two-session tests (*.postgres.test.ts).
// Set TEST_POSTGRES_URL to a role that may CREATE DATABASE; see README.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { type Db, MIGRATIONS_FOLDER } from "./client";

export type TestDatabase = {
  db: Db;
  /** The pool `db` runs on. */
  pool: Pool;
  /** A dedicated connection, ended by `drop()` if the test didn't. */
  connect(): Promise<Client>;
  /**
   * A database handle on its own connection whose next query matching `pattern` holds after it
   * returns, until `release()`, keeping whatever locks the query took. `reached` resolves then.
   */
  paused(pattern: RegExp): Promise<{ db: Db; reached: Promise<void>; release: () => void }>;
  /** Close every connection to the database, then drop it. */
  drop(): Promise<void>;
};

/** Resolves when the client's socket has fully closed (pg's `end` event). */
function closed(client: Client) {
  return new Promise<void>((resolve) => client.once("end", resolve));
}

export async function createTestDatabase(
  serverUrl: string,
  { poolMax }: { poolMax?: number } = {},
): Promise<TestDatabase> {
  const name = `gift_test_${crypto.randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: serverUrl });
  await admin.connect();
  try {
    await admin.query(`create database ${name}`);
  } finally {
    await admin.end();
  }
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;

  const pool = new Pool({ connectionString: url.toString(), max: poolMax });
  const sessions: Client[] = [];
  const poolClientsClosed: Promise<void>[] = [];
  pool.on("connect", (client) => poolClientsClosed.push(closed(client)));

  async function drop() {
    // pool.end() resolves once the pool has let go of its clients, not once their sockets have
    // closed. DROP DATABASE ... WITH (FORCE) would then terminate backends that are still
    // finishing their own shutdown, and those clients report 57P01 as an unhandled 'error'.
    await Promise.all(sessions.map((s) => s.end()));
    await pool.end();
    await Promise.all(poolClientsClosed);
    const dropper = new Client({ connectionString: serverUrl });
    await dropper.connect();
    try {
      await dropper.query(`drop database if exists ${name} with (force)`);
    } finally {
      await dropper.end();
    }
  }

  const db = drizzle({ client: pool });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } catch (error) {
    await drop();
    throw error;
  }

  async function connect() {
    const client = new Client({ connectionString: url.toString() });
    await client.connect();
    sessions.push(client);
    return client;
  }

  async function paused(pattern: RegExp) {
    const client = await connect();
    let reached!: () => void;
    let release!: () => void;
    const reachedP = new Promise<void>((resolve) => (reached = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
    let armed = true;
    (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
      const result = await query(...args);
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
      if (armed && text && pattern.test(text)) {
        armed = false;
        reached();
        await released;
      }
      return result;
    };
    return { db: drizzle({ client }) as unknown as Db, reached: reachedP, release };
  }

  return { db, pool, connect, paused, drop };
}

/** Polls `condition` every 10ms until it holds; throws after `timeoutMs`. */
export async function waitFor(condition: () => Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * Holds the client's next query matching `pattern` after it returns, until `release()`; the
 * transaction keeps whatever locks that query took while it waits.
 */
export function pauseAfter(client: Client, pattern: RegExp) {
  let reached!: () => void;
  let release!: () => void;
  const reachedP = new Promise<void>((resolve) => (reached = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
  let armed = true;
  (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
    const result = await query(...args);
    const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
    if (armed && text && pattern.test(text)) {
      armed = false;
      reached();
      await released;
    }
    return result;
  };
  return { reached: reachedP, release };
}
