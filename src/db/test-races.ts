// Test-only helpers for two-session race tests on a real Postgres server (*.postgres.test.ts).
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client, Pool } from "pg";
import type { Db } from "./client";
import { type TestDatabase, waitFor } from "./test-postgres";

export type Settled<T> = { value: T } | { error: string };

/** A promise's outcome as a value, so a deadlock or constraint error shows up in an assertion. */
export function settle<T>(promise: Promise<T>): Promise<Settled<T>> & { done: () => boolean } {
  let done = false;
  const settled = promise.then(
    (value) => ({ value }),
    (error: unknown) => {
      const pg = (error as Error).cause ?? error;
      return { error: `${(pg as { code?: string }).code ?? ""} ${String(pg)}` };
    },
  );
  void settled.finally(() => (done = true));
  return Object.assign(settled, { done: () => done });
}

export type Session = { client: Client; pid: number; db: Db };

/** A dedicated connection with its backend pid, and a Drizzle handle on it. */
export async function openSession(testDb: TestDatabase): Promise<Session> {
  const client = await testDb.connect();
  const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
  return { client, pid, db: drizzle({ client }) };
}

/** Whether backend `pid` is blocked on a lock (pg_stat_activity, read on its own connection). */
export async function waitsOnLock(pool: Pool, pid: number) {
  const { rows } = await pool.query<{ wait_event_type: string | null }>(
    "select wait_event_type from pg_stat_activity where pid = $1",
    [pid],
  );
  return rows[0]?.wait_event_type === "Lock";
}

/** Resolves once `pid` is blocked on a lock, or `p` has settled. */
export function blockedOrDone(pool: Pool, pid: number, p: { done: () => boolean }) {
  return waitFor(async () => p.done() || (await waitsOnLock(pool, pid)));
}

/**
 * Holds the client's `n`th query (1-based, counting from the next one) after it returns, until
 * `release()`; the transaction keeps every lock it holds while it waits. `reached` never resolves
 * if the client runs fewer than `n` queries. The client's own `query` is restored once it fires.
 */
export function pauseAtQuery(client: Client, n: number) {
  let reached!: () => void;
  let release!: () => void;
  const reachedP = new Promise<void>((resolve) => (reached = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const original = client.query;
  const query = original.bind(client) as (...args: unknown[]) => Promise<unknown>;
  let seen = 0;
  const restore = () => ((client as unknown as { query: unknown }).query = original);
  (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
    const result = await query(...args);
    if (++seen === n) {
      restore();
      reached();
      await released;
    }
    return result;
  };
  return { reached: reachedP, release, restore };
}

/**
 * What must hold in every database at rest, whatever ran concurrently. Foreign keys already rule
 * most of these out; the first three are what only the family lock guarantees.
 */
export async function invariantViolations(pool: Pool) {
  const { rows } = await pool.query<{ problem: string; n: number }>(`
    select 'family without an adult' as problem, count(*)::int as n from families f
      where not exists (select 1 from members m where m.family_id = f.id and m.kind = 'adult')
    union all
    select 'family without a creator', count(*)::int from families where created_by_member_id is null
    union all
    select 'kid without a manager', count(*)::int from members k where k.kind = 'kid'
      and not exists (select 1 from kid_managers km where km.kid_member_id = k.id)
    union all
    select 'member without a list', count(*)::int from members m
      where not exists (select 1 from lists l where l.member_id = m.id)
    union all
    select 'claim on a missing item', count(*)::int from claims c
      where not exists (select 1 from items i where i.id = c.item_id)
    union all
    select 'claim on your own item', count(*)::int from claims where claimer_member_id = owner_member_id
    union all
    select 'family with more than one working invite link', count(*)::int from (
      select family_id from invites where revoked_at is null group by family_id having count(*) > 1
    ) x`);
  return rows.filter((r) => r.n > 0);
}
