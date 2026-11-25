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

  return {
    db,
    pool,
    async connect() {
      const client = new Client({ connectionString: url.toString() });
      await client.connect();
      sessions.push(client);
      return client;
    },
    drop,
  };
}
