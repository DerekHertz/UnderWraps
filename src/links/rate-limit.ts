import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { linkImportCounters, linkPreviewCounters } from "@/db/schema";

// Fixed-window counters per user in the database, so the limits hold across every server instance.
// Single-link autofill (#51) and bulk import (#59) each have their own counter table, so neither
// can use up the other.

export type RateLimit = { limit: number; windowMs: number };

/** Link previews per signed-in user: plenty for filling in a list, too few to scan with. */
export const LINK_PREVIEW_LIMIT: RateLimit = { limit: 30, windowMs: 10 * 60_000 };

/**
 * Links a user may import (and so have looked up) per hour: four full batches of 25. A batch is
 * charged whole when it starts (reserveImport), so it is never cut off part way through.
 */
export const LINK_IMPORT_LIMIT: RateLimit = { limit: 100, windowMs: 60 * 60_000 };

/**
 * The database's clock when the statement starts. Not now(), which is when the transaction began:
 * an import waits for its list's lock first (src/drafts/store.ts), and a window that ran out during
 * that wait has run out. Not clock_timestamp() either, which moves while the statement runs: every
 * check and value in one counter update must read the same instant, or the window could restart
 * with the old count, or keep its start with a count meant for a new one.
 */
const dbNow = sql`statement_timestamp()`;

/** The window has run out, by the database's clock. */
function expired(windowStart: unknown, windowMs: number) {
  return sql`${windowStart} <= ${dbNow} - ${windowMs}::double precision * interval '1 millisecond'`;
}

/**
 * Counts one link preview for `userId` and says whether it is within `limit` for the current
 * window. Refused requests count too, so hammering doesn't reopen the window early.
 *
 * One statement against the database's clock: the first hit opens a window, a hit after the window
 * has run out opens a new one at 1, and any other hit adds 1. Concurrent hits queue on the row
 * lock and each sees the count the one before left, so none is lost or counted twice, whatever
 * order requests from different instances arrive in.
 */
export async function takeHit(
  db: Db,
  userId: string,
  { limit, windowMs }: RateLimit = LINK_PREVIEW_LIMIT,
): Promise<boolean> {
  const c = linkPreviewCounters;
  const over = expired(c.windowStart, windowMs);
  const [row] = await db
    .insert(c)
    .values({ userId, windowStart: dbNow, hits: 1 })
    .onConflictDoUpdate({
      target: c.userId,
      set: {
        windowStart: sql`case when ${over} then ${dbNow} else ${c.windowStart} end`,
        hits: sql`case when ${over} then 1 else ${c.hits} + 1 end`,
      },
    })
    .returning({ hits: c.hits });
  return row.hits <= limit;
}

export type Reservation = { ok: true } | { ok: false; left: number; retryInMinutes: number };

/**
 * Reserves `count` link lookups for `userId` against the import limit, all or nothing: either the
 * whole batch fits in the current window and is counted, or nothing is counted and the answer says
 * how many would fit now and when the window starts again. A refused batch costs nothing, so
 * trying a smaller one straight away works.
 *
 * One statement, as in takeHit: the conflict update only happens when the window has run out (the
 * batch opens a new one) or the batch fits, and concurrent reservations queue on the row lock, so
 * two batches can never both squeeze into the last slots.
 */
export async function reserveImport(
  db: Db,
  userId: string,
  count: number,
  { limit, windowMs }: RateLimit = LINK_IMPORT_LIMIT,
): Promise<Reservation> {
  if (!Number.isInteger(count) || count < 1 || count > limit) {
    throw new RangeError(`An import reserves 1 to ${limit} lookups, not ${count}`);
  }
  const c = linkImportCounters;
  const over = expired(c.windowStart, windowMs);
  const reserved = await db
    .insert(c)
    .values({ userId, windowStart: dbNow, hits: count })
    .onConflictDoUpdate({
      target: c.userId,
      set: {
        windowStart: sql`case when ${over} then ${dbNow} else ${c.windowStart} end`,
        hits: sql`case when ${over} then ${count} else ${c.hits} + ${count} end`,
      },
      setWhere: sql`${over} or ${c.hits} + ${count} <= ${limit}`,
    })
    .returning({ hits: c.hits });
  if (reserved.length === 1) return { ok: true };

  const [row] = await db
    .select({
      hits: c.hits,
      msLeft: sql<number>`greatest(0, extract(epoch from (${c.windowStart} + ${windowMs}::double precision * interval '1 millisecond' - ${dbNow})) * 1000)::float8`,
    })
    .from(c)
    .where(sql`${c.userId} = ${userId}`);
  return {
    ok: false,
    left: Math.max(0, limit - (row?.hits ?? 0)),
    // Never more than one window to wait, whatever the clocks say.
    retryInMinutes: Math.max(1, Math.ceil(Math.min(row?.msLeft ?? 0, windowMs) / 60_000)),
  };
}
