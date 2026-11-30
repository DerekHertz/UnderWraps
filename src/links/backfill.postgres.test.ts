// `pnpm backfill:previews` (#98) on a real Postgres server: the same rules as ./backfill.test.ts
// with the family lock guard trigger on, plus the two-session cases PGlite can't run (a membership
// change holding the family's row makes the backfill wait). Set TEST_POSTGRES_URL to a role that
// may CREATE DATABASE (see README); each run migrates a throwaway database and drops it.
import { sql } from "drizzle-orm";
import pg, { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { neonPoolConfig } from "@/db";
import type { Db } from "@/db/client";
import type { TestMember } from "@/db/test-fixtures";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTestDatabase, waitFor, type TestDatabase } from "@/db/test-postgres";
import { backfillPreviews, type BackfillOptions } from "./backfill";
import { closeDb, openExistingDb, runBackfillCli } from "./backfill-cli";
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

  it("connects to the URL's database, whatever libpq variables the process has", async () => {
    // The CLI refuses PG* variables before this point; the URL also names every part they could
    // fill in (host, port, database, user), so pg never falls back to them.
    const target = { driver: "postgres" as const, source: "DATABASE_URL", url: testDb.url };
    const saved = { ...process.env };
    Object.assign(process.env, { PGDATABASE: "postgres", PGHOST: "192.0.2.1", PGPORT: "1" });
    let opened: Db | undefined;
    try {
      opened = await openExistingDb(target);
      const result = await opened.execute(sql`select current_database() as name`);
      const [row] = (result as unknown as { rows: { name: string }[] }).rows;
      expect(row.name).toBe(new URL(testDb.url).pathname.slice(1));
    } finally {
      if (opened) await closeDb(opened);
      for (const key of ["PGDATABASE", "PGHOST", "PGPORT"]) delete process.env[key];
      Object.assign(process.env, saved);
    }
  }, 60_000);

  describe("the server says what the CLI reached (#100 review, round 3)", () => {
    /** The CLI on `url` with the real opener: its exit code, output, and Connected line's parts. */
    async function cliOn(url: string, argv: string[] = []) {
      const lines: string[] = [];
      const code = await runBackfillCli({
        argv,
        env: { DATABASE_URL: url },
        loadEnv: () => ({ files: [], env: { DATABASE_URL: url } }),
        openDb: openExistingDb,
        closeDb,
        lookup: fixtureLookup,
        log: (line) => lines.push(line),
        delayMs: 0,
      });
      const out = lines.join("\n");
      const connected =
        /^Connected: database "(.*)" as role "(.*)", schema ([^\s,]+)(?:, Neon branch "(.*)")? \(fingerprint ([0-9a-f]{10})\)$/m.exec(
          out,
        );
      return {
        code,
        out,
        database: connected?.[1],
        role: connected?.[2],
        schema: connected?.[3],
        branch: connected?.[4],
        fingerprint: connected?.[5],
      };
    }

    /** What the app's own pool (src/db/index.ts) reaches with `url`. */
    async function appDatabase(url: string) {
      const pool = new Pool(neonPoolConfig(url));
      try {
        const { rows } = await pool.query<{ name: string }>("select current_database() as name");
        return rows[0].name;
      } finally {
        await pool.end();
      }
    }

    it("a %40 in the database name reaches the app's database, not the decoded one", async () => {
      // Codex's probe: pg keeps `%40` in a database name (decodeURI); the round-2 CLI decoded it to
      // `@` and scanned another database, under a fingerprint that matched between its own runs.
      const base = `gift_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
      const encoded = await createTestDatabase(serverUrl!, { poolMax: 2, name: `${base}%40group` });
      const decoded = await createTestDatabase(serverUrl!, { poolMax: 2, name: `${base}@group` });
      try {
        const wishOwner = await seedFamily(encoded.db);
        await seedWish(encoded.db, wishOwner, { url: shop.url("/full") });
        expect(encoded.url).toContain(`/${base}%40group`);
        expect(await appDatabase(encoded.url)).toBe(`${base}%40group`);

        const dry = await cliOn(encoded.url);
        const applied = await cliOn(encoded.url, ["--apply"]);
        expect(dry.code).toBe(0);
        expect(dry.out).toContain("would fill: 1");
        expect(dry.database).toBe(`${base}%40group`);
        expect(applied.code).toBe(0);
        expect(applied.out).toContain("filled: 1");
        expect(applied.fingerprint).toBe(dry.fingerprint);
        expect((await allWishes(encoded.db))[0]).toMatchObject({ priceCents: 2499 });
        expect(await allWishes(decoded.db)).toEqual([]);

        // Another database on the same server: another fingerprint.
        const other = await cliOn(testDb.url);
        expect(other.code).toBe(0);
        expect(other.fingerprint).not.toBe(dry.fingerprint);
        for (const result of [dry, applied, other]) {
          expect(result.out).not.toContain(encoded.url);
          expect(result.out).not.toContain(new URL(serverUrl!).host);
        }
      } finally {
        await encoded.drop();
        await decoded.drop();
      }
    }, 60_000);

    it("a URL without a user name is refused; each role prints its own fingerprint and reads public.items", async () => {
      // Codex's probe: with no user name pg logged in as the OS user, whose search_path found its
      // own schema's `items` first: another table, the same fingerprint.
      const role = `gift_test_role_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      const password = `pw-${crypto.randomUUID()}`;
      const database = new URL(testDb.url).pathname.slice(1);
      const admin = await testDb.connect();
      await admin.query(`create role ${role} login password '${password}'`);
      try {
        await admin.query(`create schema ${role} authorization ${role}`);
        await admin.query(`create table ${role}.items (like public.items including defaults)`);
        await admin.query(`grant select, update on ${role}.items to ${role}`);
        await admin.query(
          `alter role ${role} in database ${database} set search_path = ${role}, public`,
        );
        await admin.query(`grant usage on schema drizzle to ${role}`);
        await admin.query(`grant select on all tables in schema drizzle to ${role}`);
        await admin.query(`grant select, update on all tables in schema public to ${role}`);
        const id = await seedWish(db, owner, { url: shop.url("/full") });

        const asRole = new URL(testDb.url);
        asRole.username = role;
        asRole.password = password;
        const noUser = new URL(testDb.url);
        noUser.username = "";
        noUser.password = "";

        // pg's stand-in for a missing user name is the OS user (USERNAME, read when pg loads): make
        // that the role, as in Codex's run.
        const osUser = pg.defaults.user;
        pg.defaults.user = role;
        const refused = await cliOn(noUser.toString()).finally(() => (pg.defaults.user = osUser));
        expect(refused.code).toBe(2);
        expect(refused.out).toContain("has no user name");
        expect(refused.fingerprint).toBeUndefined();

        const asOwner = await cliOn(testDb.url);
        const dryAsRole = await cliOn(asRole.toString());
        expect(asOwner.code).toBe(0);
        expect(dryAsRole.code).toBe(0);
        expect(dryAsRole.role).toBe(role);
        expect(asOwner.role).not.toBe(role);
        expect([asOwner.schema, dryAsRole.schema]).toEqual(["public", "public"]);
        expect(dryAsRole.fingerprint).not.toBe(asOwner.fingerprint);
        // Both read the app's table, not the role's own.
        expect(asOwner.out).toContain("would fill: 1");
        expect(dryAsRole.out).toContain("would fill: 1");

        const appliedAsRole = await cliOn(asRole.toString(), ["--apply"]);
        expect(appliedAsRole.fingerprint).toBe(dryAsRole.fingerprint);
        expect(appliedAsRole.out).toContain("filled: 1");
        expect((await wishRow(db, id)).priceCents).toBe(2499);
        const { rows } = await admin.query(`select count(*)::int as n from ${role}.items`);
        expect(rows[0].n).toBe(0);
        for (const result of [refused, asOwner, dryAsRole, appliedAsRole]) {
          expect(result.out).not.toContain(password);
        }
      } finally {
        await admin.query(`drop schema if exists ${role} cascade`);
        await admin.query(`drop owned by ${role}`);
        await admin.query(`alter role ${role} in database ${database} reset all`);
        await admin.query(`drop role ${role}`);
      }
    }, 60_000);

    it("two Neon branches of one database print two fingerprints (#100 review, round 4)", async () => {
      // Codex's repro: a Neon branch inherits its parent's system identifier, database oid and
      // `items` oid, so a preview branch and production printed one fingerprint. Here one database
      // plays both: only Neon's settings, which its compute writes for every session, differ.
      const database = new URL(testDb.url).pathname.slice(1);
      const admin = await testDb.connect();
      const asBranch = async (branch: string | null) => {
        await admin.query(
          branch
            ? `alter database "${database}" set neon.project_id = 'proj-review'`
            : `alter database "${database}" reset neon.project_id`,
        );
        await admin.query(
          branch
            ? `alter database "${database}" set neon.branch_id = '${branch}'`
            : `alter database "${database}" reset neon.branch_id`,
        );
        return cliOn(testDb.url);
      };
      try {
        const vanilla = await asBranch(null);
        const production = await asBranch("br-production");
        const preview = await asBranch("br-preview");
        const productionAgain = await asBranch("br-production");
        const vanillaAgain = await asBranch(null);

        for (const result of [vanilla, production, preview, productionAgain, vanillaAgain]) {
          expect(result.code).toBe(0);
          expect(result.fingerprint).toMatch(/^[0-9a-f]{10}$/);
        }
        expect(preview.fingerprint).not.toBe(production.fingerprint);
        expect(productionAgain.fingerprint).toBe(production.fingerprint);
        expect(production.fingerprint).not.toBe(vanilla.fingerprint);
        expect(vanilla.branch).toBeUndefined();
        expect(production.branch).toBe("br-production");
        expect(preview.branch).toBe("br-preview");
        expect(vanillaAgain.branch).toBeUndefined();
        expect(vanillaAgain.fingerprint).toBe(vanilla.fingerprint);
      } finally {
        await admin.query(`alter database "${database}" reset neon.project_id`);
        await admin.query(`alter database "${database}" reset neon.branch_id`);
      }
    }, 60_000);
  });
});
