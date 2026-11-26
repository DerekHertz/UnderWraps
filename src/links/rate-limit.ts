import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { linkPreviewCounters } from "@/db/schema";

// A fixed-window counter per user in the database, so the limit holds across every server instance.

export type RateLimit = { limit: number; windowMs: number };

/** Link previews per signed-in user: plenty for filling in a list, too few to scan with. */
export const LINK_PREVIEW_LIMIT: RateLimit = { limit: 30, windowMs: 10 * 60_000 };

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
  const expired = sql`${c.windowStart} <= now() - ${windowMs}::double precision * interval '1 millisecond'`;
  const [row] = await db
    .insert(c)
    .values({ userId, windowStart: sql`now()`, hits: 1 })
    .onConflictDoUpdate({
      target: c.userId,
      set: {
        windowStart: sql`case when ${expired} then now() else ${c.windowStart} end`,
        hits: sql`case when ${expired} then 1 else ${c.hits} + 1 end`,
      },
    })
    .returning({ hits: c.hits });
  return row.hits <= limit;
}
