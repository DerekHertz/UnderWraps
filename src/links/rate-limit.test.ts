import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { linkImportCounters, linkPreviewCounters, members, users } from "@/db/schema";
import { addAdult, createFamily } from "@/db/test-fixtures";
import { LINK_IMPORT_LIMIT, LINK_PREVIEW_LIMIT, reserveImport, takeHit } from "./rate-limit";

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

describe("reserveImport", () => {
  const IMPORT = { limit: 10, windowMs: 60_000 };
  const importCounter = (userId: string) =>
    db.select().from(linkImportCounters).where(eq(linkImportCounters.userId, userId));

  it("reserves whole batches while they fit, and refuses one that doesn't without charging it", async () => {
    const eve = await newUser("Eve");
    expect(await reserveImport(db, eve, 4, IMPORT)).toEqual({ ok: true });
    expect(await reserveImport(db, eve, 4, IMPORT)).toEqual({ ok: true });
    // 8 used: a batch of 3 is refused whole, with how many would fit and when to come back.
    expect(await reserveImport(db, eve, 3, IMPORT)).toEqual({
      ok: false,
      left: 2,
      retryInMinutes: 1,
    });
    // The refusal cost nothing: the 2 that are left still fit.
    expect(await reserveImport(db, eve, 2, IMPORT)).toEqual({ ok: true });
    expect(await reserveImport(db, eve, 1, IMPORT)).toMatchObject({ ok: false, left: 0 });
    expect((await importCounter(eve))[0].hits).toBe(10);
  });

  it("opens a new window, at the batch's size, once the old one has run out", async () => {
    const fay = await newUser("Fay");
    await reserveImport(db, fay, 10, IMPORT);
    expect(await reserveImport(db, fay, 1, IMPORT)).toMatchObject({ ok: false });
    await db
      .update(linkImportCounters)
      .set({ windowStart: sql`now() - interval '61 seconds'` })
      .where(eq(linkImportCounters.userId, fay));
    expect(await reserveImport(db, fay, 7, IMPORT)).toEqual({ ok: true });
    expect((await importCounter(fay))[0].hits).toBe(7);
  });

  it("admits exactly what fits of concurrent batches", async () => {
    const gus = await newUser("Gus");
    const results = await Promise.all(
      Array.from({ length: 6 }, () => reserveImport(db, gus, 3, IMPORT)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect((await importCounter(gus))[0].hits).toBe(9);
  });

  it("is counted apart from single-link previews: neither uses up the other", async () => {
    const hal = await newUser("Hal");
    for (let i = 0; i < LINK_PREVIEW_LIMIT.limit; i++) await takeHit(db, hal);
    expect(await takeHit(db, hal)).toBe(false);
    // Previews used up; a whole import still fits.
    for (let i = 0; i < LINK_IMPORT_LIMIT.limit / 25; i++) {
      expect(await reserveImport(db, hal, 25)).toEqual({ ok: true });
    }
    expect(await reserveImport(db, hal, 1)).toMatchObject({ ok: false, left: 0 });

    // And imports used up leave previews alone.
    const ivy = await newUser("Ivy");
    await reserveImport(db, ivy, LINK_IMPORT_LIMIT.limit);
    expect(await takeHit(db, ivy)).toBe(true);
    expect((await counters(ivy))[0].hits).toBe(1);
  });

  it("refuses a batch size it could never take", async () => {
    const jo = await newUser("Jo");
    for (const size of [0, -1, 1.5, 11]) {
      await expect(reserveImport(db, jo, size, IMPORT)).rejects.toThrow(RangeError);
    }
  });

  it("goes when its user is deleted", async () => {
    const kim = await newUser("Kim");
    await reserveImport(db, kim, 1, IMPORT);
    await db.delete(users).where(eq(users.id, kim));
    expect(await importCounter(kim)).toEqual([]);
  });
});
