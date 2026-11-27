import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER } from "./client";

// Migration 0007 (#50) backfills families.created_by_member_id for families made before it. This
// builds a database at the migration before it, as production will be, fills it with pre-#50
// rows, then applies the real migrations folder on top, the way `pnpm db:migrate` does on deploy.

const TAG = "0007_families_created_by";
const scratch = mkdtempSync(path.join(tmpdir(), "gift-0007-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The migrations folder as it stood before `TAG`: same files, journal cut off just before it. */
function migrationsBefore(tag: string) {
  const dir = path.join(scratch, "before");
  cpSync(MIGRATIONS_FOLDER, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  const at = journal.entries.findIndex((e) => e.tag === tag);
  expect(at, `${tag} is in the journal`).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, at);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

/** Fixed, readable ids; the seed rows below are literal SQL. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe(`migration ${TAG}`, () => {
  it("gives each existing family its longest-standing adult as creator", async () => {
    const db = drizzle({ client: new PGlite() });
    try {
      await migrate(db, { migrationsFolder: migrationsBefore(TAG) });
      await db.$client.exec(`
        insert into users (id, email) values
          ('u1', 'u1@example.test'), ('u2', 'u2@example.test'), ('u3', 'u3@example.test'),
          ('u4', 'u4@example.test'), ('u5', 'u5@example.test'), ('u6', 'u6@example.test');
        insert into families (id, name) values
          ('${id(1)}', 'Earliest wins'), ('${id(2)}', 'Tie on time'), ('${id(3)}', 'Kid came first'),
          ('${id(4)}', 'Nobody left');
        -- Family 1: the adult who joined later is listed first; the earlier one is the creator.
        insert into members (id, family_id, kind, user_id, display_name, created_at) values
          ('${id(12)}', '${id(1)}', 'adult', 'u1', 'Later', '2026-11-02T00:00:00Z'),
          ('${id(11)}', '${id(1)}', 'adult', 'u2', 'Earlier', '2026-11-01T00:00:00Z');
        -- Family 2: same moment, so the smaller id decides.
        insert into members (id, family_id, kind, user_id, display_name, created_at) values
          ('${id(22)}', '${id(2)}', 'adult', 'u3', 'Bigger id', '2026-11-01T00:00:00Z'),
          ('${id(21)}', '${id(2)}', 'adult', 'u4', 'Smaller id', '2026-11-01T00:00:00Z');
      `);
      // Family 3: a kid older than every adult is never the creator.
      await db.transaction(async (tx) => {
        await tx.execute(
          sql.raw(`
          insert into members (id, family_id, kind, user_id, display_name, created_at) values
            ('${id(31)}', '${id(3)}', 'kid', null, 'Kid', '2026-10-01T00:00:00Z'),
            ('${id(32)}', '${id(3)}', 'adult', 'u5', 'Parent', '2026-11-05T00:00:00Z'),
            ('${id(33)}', '${id(3)}', 'adult', 'u6', 'Other', '2026-11-06T00:00:00Z')`),
        );
        await tx.execute(
          sql.raw(`
          insert into kid_managers (family_id, kid_member_id, manager_member_id)
          values ('${id(3)}', '${id(31)}', '${id(32)}')`),
        );
      });

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const rows = await db.execute<{ id: string; creator: string | null }>(sql`
        select id, created_by_member_id as creator from families order by id`);
      expect(rows.rows).toEqual([
        { id: id(1), creator: id(11) },
        { id: id(2), creator: id(21) },
        { id: id(3), creator: id(32) },
        // Family 4 has no adult, so nobody.
        { id: id(4), creator: null },
      ]);
      // The constraint holds the backfilled creators: deleting one without a handoff fails.
      await expect(db.execute(sql`delete from members where id = ${id(11)}`)).rejects.toThrow();
    } finally {
      await db.$client.close();
    }
    // Two PGlite migrate runs (up to 0006, then 0007) take ~3.5 s while the full suite runs.
  }, 30_000);
});
