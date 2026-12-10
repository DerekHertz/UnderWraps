import type { Client } from "pg";
import type { Db } from "./client";

/**
 * The driver object a {@link Db} keeps on `$client`: a pg Pool or Client (Neon), or PGlite.
 * `Db` is driver-neutral and does not expose `$client`. pg's `Client.query` is overloaded, so a
 * test cannot replace it without a cast; this type is one callable instead.
 */
export type DriverClient = {
  query: (...args: unknown[]) => Promise<{ rows: unknown[] }>;
  connect?: () => Promise<{
    query: (text: string) => Promise<{ rows: unknown[] }>;
    release: (destroy?: boolean) => void;
  }>;
  close?: () => void | Promise<void>;
  end?: () => void | Promise<void>;
  exec?: (sql: string) => Promise<unknown>;
  totalCount?: unknown;
  idleCount?: unknown;
  waitingCount?: unknown;
  options?: { max?: unknown };
};

/**
 * The driver behind `source`. A `Db` unwraps `$client`; a pg `Client` is itself, so a test can
 * replace `query`. Both casts live here. A Drizzle transaction type-checks as a `Db` but has no
 * `$client`, and its `query` is the relational-query object, so it throws instead.
 */
export function clientOf(source: Db | Client): DriverClient {
  const underlying = (source as unknown as { $client?: unknown }).$client ?? source;
  if (typeof (underlying as { query?: unknown }).query !== "function") {
    throw new TypeError(
      "clientOf() needs a database built by drizzle() or a pg Client; a Drizzle transaction has no driver client.",
    );
  }
  return underlying as DriverClient;
}

/**
 * Rows from `db.execute` on a neutral {@link Db}. That type erases the driver's result to
 * `unknown`, so `.rows` is not on it. pg and PGlite both return `{ rows }`.
 */
export function rowsOf<T>(result: unknown): T[] {
  return (result as { rows: T[] }).rows;
}
