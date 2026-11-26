import { and, eq, lt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { rateLimitHits } from "@/db/schema";

// A fixed-window counter in the database, so the limit holds across every server instance.

export type RateLimit = { limit: number; windowMs: number };

/** Link previews per signed-in user: plenty for filling in a list, too few to scan with. */
export const LINK_PREVIEW_LIMIT: RateLimit = { limit: 30, windowMs: 10 * 60_000 };

/**
 * Counts one request for `key` and says whether it is within `limit` for the current window.
 * Refused requests count too, so hammering doesn't reopen the window early.
 */
export async function takeHit(
  db: Db,
  key: string,
  { limit, windowMs }: RateLimit,
  now = new Date(),
): Promise<boolean> {
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const [row] = await db
    .insert(rateLimitHits)
    .values({ key, windowStart, hits: 1 })
    .onConflictDoUpdate({
      target: [rateLimitHits.key, rateLimitHits.windowStart],
      set: { hits: sql`${rateLimitHits.hits} + 1` },
    })
    .returning({ hits: rateLimitHits.hits });
  await db
    .delete(rateLimitHits)
    .where(and(eq(rateLimitHits.key, key), lt(rateLimitHits.windowStart, windowStart)));
  return row.hits <= limit;
}
