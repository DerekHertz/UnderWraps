// The items.url check on a real Postgres server (#90): a wish may have no link, but a link it has is
// still an http(s) one. The database starts as production was before 0009, with wishes on it, so
// the test also shows 0009 is safe there: it only relaxes NOT NULL and widens the check, and every
// existing row comes through untouched. Set TEST_POSTGRES_URL to a role that may CREATE DATABASE
// (see README).
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER } from "./client";
import { items } from "./schema";
import { addAdult, addItem, createFamily, pgError, PG } from "./test-fixtures";
import { createTestDatabase, type TestDatabase } from "./test-postgres";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

/** The migration that made the link optional. */
const OPTIONAL_LINK = "0009_items_url_optional";

/** A copy of the migrations folder holding only those before `tag`. */
function migrationsBefore(tag: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "gift-migrations-"));
  mkdirSync(path.join(dir, "meta"));
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8"),
  );
  const stop = journal.entries.findIndex((entry: { tag: string }) => entry.tag === tag);
  if (stop < 1) throw new Error(`no migration ${tag}`);
  journal.entries = journal.entries.slice(0, stop);
  writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify(journal));
  for (const file of readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith(".sql"))) {
    copyFileSync(path.join(MIGRATIONS_FOLDER, file), path.join(dir, file));
  }
  return dir;
}

describe.skipIf(!serverUrl)("items.url on a real Postgres server (#90)", () => {
  let testDb: TestDatabase;
  let before: string;

  beforeAll(async () => {
    before = migrationsBefore(OPTIONAL_LINK);
    testDb = await createTestDatabase(serverUrl!, { migrationsFolder: before });
  });

  afterAll(async () => {
    if (before) rmSync(before, { recursive: true, force: true });
    await testDb?.drop();
  });

  const rows = () => testDb.pool.query("select * from items order by seq").then((r) => r.rows);

  it(`${OPTIONAL_LINK} leaves the wishes already there untouched`, async () => {
    const { db } = testDb;
    const owner = await addAdult(db, await createFamily(db));
    await addItem(db, owner, { title: "Hario V60 kit", priceCents: 34_00, priority: true });
    await addItem(db, owner, { url: "http://shop.example.test/a?b=c", note: "Blue" });
    // Before it, every wish has a link.
    expect((await pgError(addItem(db, owner, { url: null }))).code).toBe("23502");
    const existing = await rows();
    expect(existing).toHaveLength(2);

    await migrate(db as unknown as NodePgDatabase, { migrationsFolder: MIGRATIONS_FOLDER });
    expect(await rows()).toEqual(existing);
  });

  it("then accepts a wish with no link; a link is still http(s) and at most 2048 characters", async () => {
    const { db } = testDb;
    const owner = await addAdult(db, await createFamily(db));
    const socks = await addItem(db, owner, { title: "Socks", url: null });
    const [row] = await db.select({ url: items.url }).from(items).where(eq(items.id, socks));
    expect(row).toEqual({ url: null });

    for (const url of [
      "javascript:alert(1)",
      "",
      "shop.example.test/x",
      `https://x.test/${"a".repeat(2048)}`,
    ]) {
      expect(await pgError(addItem(db, owner, { url })), url.slice(0, 30)).toEqual({
        code: PG.checkViolation,
        constraint: "items_url_http",
      });
    }
    // Clearing a link is allowed, putting a bad one back isn't.
    const linked = await addItem(db, owner);
    await db.update(items).set({ url: null }).where(eq(items.id, linked));
    expect(
      await pgError(db.update(items).set({ url: "data:text/html,x" }).where(eq(items.id, linked))),
    ).toEqual({ code: PG.checkViolation, constraint: "items_url_http" });
  });
});
