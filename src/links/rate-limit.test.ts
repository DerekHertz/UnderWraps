import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { rateLimitHits } from "@/db/schema";
import { takeHit } from "./rate-limit";

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

const LIMIT = { limit: 3, windowMs: 60_000 };
const at = (iso: string) => new Date(iso);

describe("takeHit", () => {
  it("allows `limit` hits per key per window, then refuses until the next window", async () => {
    const results = [];
    for (let i = 0; i < 5; i++)
      results.push(await takeHit(db, "ann", LIMIT, at("2026-11-25T10:00:10Z")));
    expect(results).toEqual([true, true, true, false, false]);
    // Another key has its own count.
    expect(await takeHit(db, "ben", LIMIT, at("2026-11-25T10:00:20Z"))).toBe(true);
    // The next window starts fresh, and the old one is cleared away.
    expect(await takeHit(db, "ann", LIMIT, at("2026-11-25T10:01:00Z"))).toBe(true);
    const rows = await db.select().from(rateLimitHits);
    expect(rows.filter((r) => r.key === "ann")).toEqual([
      { key: "ann", windowStart: at("2026-11-25T10:01:00Z"), hits: 1 },
    ]);
  });

  it("counts concurrent hits exactly", async () => {
    const now = at("2026-11-25T11:00:00Z");
    const results = await Promise.all(
      Array.from({ length: 10 }, () => takeHit(db, "cal", LIMIT, now)),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
  });
});
