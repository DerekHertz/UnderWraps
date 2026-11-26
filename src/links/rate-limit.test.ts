import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { linkPreviewCounters, members, users } from "@/db/schema";
import { addAdult, createFamily } from "@/db/test-fixtures";
import { takeHit } from "./rate-limit";

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

const LIMIT = { limit: 3, windowMs: 60_000 };

async function newUser(name: string): Promise<string> {
  const member = await addAdult(db, await createFamily(db), name);
  const [row] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.id, member.id));
  return row.userId!;
}

const counters = (userId: string) =>
  db.select().from(linkPreviewCounters).where(eq(linkPreviewCounters.userId, userId));

describe("takeHit", () => {
  it("allows `limit` hits per user per window, then refuses until the window runs out", async () => {
    const ann = await newUser("Ann");
    const ben = await newUser("Ben");
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await takeHit(db, ann, LIMIT));
    expect(results).toEqual([true, true, true, false, false]);
    // Another user has their own count.
    expect(await takeHit(db, ben, LIMIT)).toBe(true);
    // Once the window has run out (by the database's clock), the count starts again in place.
    await db
      .update(linkPreviewCounters)
      .set({ windowStart: sql`now() - interval '61 seconds'` })
      .where(eq(linkPreviewCounters.userId, ann));
    expect(await takeHit(db, ann, LIMIT)).toBe(true);
    const rows = await counters(ann);
    expect(rows).toHaveLength(1);
    expect(rows[0].hits).toBe(1);
    expect(Date.now() - rows[0].windowStart.getTime()).toBeLessThan(60_000);
  });

  it("counts concurrent hits exactly", async () => {
    const cal = await newUser("Cal");
    const results = await Promise.all(Array.from({ length: 10 }, () => takeHit(db, cal, LIMIT)));
    expect(results.filter(Boolean)).toHaveLength(3);
    expect((await counters(cal))[0].hits).toBe(10);
  });

  it("goes when its user is deleted", async () => {
    const dee = await newUser("Dee");
    await takeHit(db, dee, LIMIT);
    expect(await counters(dee)).toHaveLength(1);
    await db.delete(users).where(eq(users.id, dee));
    expect(await counters(dee)).toEqual([]);
  });
});
