// `pnpm backfill:previews` (#98) on a real Postgres server: the same rules as ./backfill.test.ts
// with the family lock guard trigger on, plus the two-session cases PGlite can't run (a membership
// change holding the family's row makes the backfill wait). Set TEST_POSTGRES_URL to a role that
// may CREATE DATABASE (see README); each run migrates a throwaway database and drops it.
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import type { TestMember } from "@/db/test-fixtures";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTestDatabase, waitFor, type TestDatabase } from "@/db/test-postgres";
import { backfillPreviews, type BackfillOptions } from "./backfill";
import { closeDb, openExistingDb, parsePostgresUrl, runBackfillCli } from "./backfill-cli";
import {
  allWishes,
  editWish,
  fixtureLookup,
  LEGACY_NEXT_MIGRATION,
  LEGACY_SEED_SQL,
  legacyState,
  migrationsBefore,
  openShop,
  seedFamily,
  seedWish,
  wishRow,
  type Shop,
} from "./test-backfill-shop";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

describe.skipIf(!serverUrl)("link details backfill on a real Postgres server", () => {
  let testDb: TestDatabase;
  let db: Db;
  let shop: Shop;
  let owner: TestMember;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 4 });
    ({ db } = testDb);
    await installFamilyLockGuard(db);
    shop = await openShop();
  }, 60_000);
  afterAll(async () => {
    await shop?.close();
    await testDb?.drop();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate users, families cascade`);
    owner = await seedFamily(db);
  });

  const run = (options: Partial<BackfillOptions> = {}) =>
    backfillPreviews(db, {
      apply: false,
      lookup: fixtureLookup,
      delayMs: 0,
      sleep: async () => {},
      ...options,
    });

  it("fills only empty fields, keeps typed titles, and a second --apply changes nothing", async () => {
    const bare = await seedWish(db, owner, { url: shop.url("/full") });
    const typed = await seedWish(db, owner, {
      title: "Mug for Dad",
      url: shop.url("/full"),
      priceCents: 1000,
    });
    const failed = await seedWish(db, owner, { url: shop.url("/gone") });
    const failedBefore = await wishRow(db, failed);

    await run({ apply: true });
    expect(await wishRow(db, bare)).toMatchObject({
      title: "Trail mug",
      priceCents: 2499,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(await wishRow(db, typed)).toMatchObject({
      title: "Mug for Dad",
      priceCents: 1000,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(await wishRow(db, failed)).toEqual(failedBefore);

    const afterFirst = await allWishes(db);
    const second = await run({ apply: true });
    expect(await allWishes(db)).toEqual(afterFirst);
    expect(second.wishes.map((w) => w.outcome)).toEqual(["nothing-found"]);
  });

  it("a dry run writes nothing", async () => {
    await seedWish(db, owner, { url: shop.url("/full") });
    const before = await allWishes(db);
    const report = await run();
    expect(report.wishes.map((w) => w.outcome)).toEqual(["would-fill"]);
    expect(await allWishes(db)).toEqual(before);
  });

  it("waits for a membership change holding the family's row, then writes", async () => {
    const id = await seedWish(db, owner, { url: shop.url("/full") });
    // Another session holds the family row as a membership change would (FOR NO KEY UPDATE).
    const holder = await testDb.connect();
    await holder.query("begin");
    await holder.query("select id from families where id = $1 for no key update", [owner.familyId]);

    let done = false;
    const applying = run({ apply: true }).finally(() => (done = true));
    // The backfill's transaction is blocked on the family row's lock, with nothing written.
    await waitFor(async () => {
      const { rows } = await testDb.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
            and query ilike '%from "families"%for share%'`,
      );
      return rows[0].n === 1;
    }, 15_000);
    expect(done).toBe(false);
    expect((await wishRow(db, id)).priceCents).toBeNull();

    await holder.query("commit");
    const report = await applying;
    expect(report.wishes).toEqual([expect.objectContaining({ id, outcome: "filled" })]);
    expect((await wishRow(db, id)).priceCents).toBe(2499);
  });

  it("an edit holding the wish's row wins over the backfill's lookup", async () => {
    const id = await seedWish(db, owner, { url: shop.url("/full") });
    // A wish edit in flight: the family row shared, the wish row updated, not yet committed.
    const editor = await testDb.connect();
    await editor.query("begin");
    await editor.query(
      "select set_config('app.family_lock', $1, true), id from families where id = $2 for share",
      [`1:write:${owner.familyId}`, owner.familyId],
    );
    await editor.query(
      "update items set title = 'Typed by hand', price_cents = 700 where id = $1",
      [id],
    );

    const applying = run({ apply: true });
    await waitFor(async () => {
      const { rows } = await testDb.pool.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
            and query ilike '%from "items"%for no key update%'`,
      );
      return rows[0].n === 1;
    }, 15_000);
    await editor.query("commit");

    const report = await applying;
    expect(await wishRow(db, id)).toMatchObject({
      title: "Typed by hand",
      priceCents: 700,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(report.wishes).toEqual([expect.objectContaining({ fields: ["picture"] })]);
  });

  it("a link changed mid-run gets nothing; a price cleared mid-run stays cleared", async () => {
    const moved = await seedWish(db, owner, { url: shop.url("/full") });
    const cleared = await seedWish(db, owner, {
      title: "Mug for Dad",
      url: shop.url("/full", "other"),
      priceCents: 1000,
    });
    const report = await run({
      apply: true,
      lookup: async (url) => {
        const found = await fixtureLookup(url);
        if (url.includes("//other.")) await editWish(db, owner, cleared, { priceCents: null });
        else await editWish(db, owner, moved, { url: shop.url("/no-price"), title: "Socks" });
        return found;
      },
    });
    expect(await wishRow(db, moved)).toMatchObject({
      url: shop.url("/no-price"),
      title: "Socks",
      priceCents: null,
      imageUrl: null,
    });
    expect(await wishRow(db, cleared)).toMatchObject({
      title: "Mug for Dad",
      priceCents: null,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(report.wishes.map((w) => [w.id, w.outcome, w.fields])).toEqual([
      [moved, "changed-meanwhile", []],
      [cleared, "filled", ["picture"]],
    ]);
  });

  it("the CLI opens a database at an older migration as it is, refuses it, and writes nothing", async () => {
    const scratch = mkdtempSync(path.join(tmpdir(), "gift-backfill-pg-"));
    const legacy = await createTestDatabase(serverUrl!, {
      poolMax: 2,
      migrationsFolder: migrationsBefore(LEGACY_NEXT_MIGRATION, scratch),
    });
    try {
      await legacy.pool.query(LEGACY_SEED_SQL);
      const before = await legacyState(legacy.db);
      for (const argv of [[], ["--apply"]]) {
        const lines: string[] = [];
        const code = await runBackfillCli({
          argv,
          env: { DATABASE_URL: legacy.url },
          loadEnv: () => ({ files: [], env: { DATABASE_URL: legacy.url } }),
          openDb: openExistingDb,
          closeDb,
          lookup: fixtureLookup,
          log: (line) => lines.push(line),
          delayMs: 0,
        });
        const out = lines.join("\n");
        expect(code).toBe(2);
        expect(out).toContain("is at migration 0006_claim_contributors");
        expect(out).not.toContain(legacy.url);
      }
      expect(await legacyState(legacy.db)).toEqual(before);
    } finally {
      await legacy.drop();
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 60_000);

  it("connects to exactly the parsed target, whatever libpq variables the process has", async () => {
    // The CLI refuses PG* variables before this point; the pool also never reads them, because it
    // gets host, port and database explicitly instead of a connection string.
    const target = { ...parsePostgresUrl(testDb.url), source: "DATABASE_URL" };
    const saved = { ...process.env };
    Object.assign(process.env, { PGDATABASE: "postgres", PGHOST: "192.0.2.1", PGPORT: "1" });
    let opened: Db | undefined;
    try {
      opened = await openExistingDb(target);
      const result = await opened.execute(sql`select current_database() as name`);
      const [row] = (result as unknown as { rows: { name: string }[] }).rows;
      expect(row.name).toBe(target.database);
    } finally {
      if (opened) await closeDb(opened);
      for (const key of ["PGDATABASE", "PGHOST", "PGPORT"]) delete process.env[key];
      Object.assign(process.env, saved);
    }
  }, 60_000);
});
