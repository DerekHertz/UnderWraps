import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { describe, expect, it } from "vitest";
import { analyzeSql, checkMigrations, drizzleChunks, JOURNAL } from "./check-migrations-lib.mjs";

type Entry = { idx: number; version: string; when: number; tag: string; breakpoints: boolean };
const entry = (idx: number, tag: string): Entry => ({
  idx,
  version: "7",
  when: 1_800_000_000_000 + idx,
  tag,
  breakpoints: true,
});
const journal = (entries: Entry[]) =>
  JSON.stringify({ version: "7", dialect: "postgresql", entries });

// The schema before the new migration: items has one CHECK (items_url_http); claims has a UNIQUE.
const SNAPSHOT = JSON.stringify({
  enums: {},
  tables: {
    "public.items": { checkConstraints: { items_url_http: { name: "items_url_http" } } },
    "public.claims": { uniqueConstraints: { claims_item_unique: { name: "claims_item_unique" } } },
  },
});
const BASE_ENTRIES = [entry(0, "0000_init"), entry(1, "0001_more")];
const base = () =>
  new Map([
    [JOURNAL, journal(BASE_ENTRIES)],
    ["drizzle/0000_init.sql", 'CREATE TABLE "items" ("id" uuid PRIMARY KEY);'],
    ["drizzle/0001_more.sql", 'ALTER TABLE "items" ADD COLUMN "note" text;'],
    ["drizzle/meta/0000_snapshot.json", JSON.stringify({ enums: {} })],
    ["drizzle/meta/0001_snapshot.json", SNAPSHOT],
  ]);
/** HEAD = the merge base plus one new migration, 0002_new. */
const withMigration = (sql: string, snapshot = SNAPSHOT) => {
  const head = base();
  head.set(JOURNAL, journal([...BASE_ENTRIES, entry(2, "0002_new")]));
  head.set("drizzle/0002_new.sql", sql);
  head.set("drizzle/meta/0002_snapshot.json", snapshot);
  return head;
};
const check = (sql: string) => checkMigrations(base(), withMigration(sql));
const kinds = (sql: string) => analyzeSql(sql, JSON.parse(SNAPSHOT)).findings.map((f) => f.kind);

// Every bypass from the review of c0f7299 (PR #107, blockers 1 to 7). Each passed there.
describe("checkMigrations: the review's bypasses fail", () => {
  it.each([
    // 1. Split like drizzle, lex like Postgres.
    ["SELECT 1; -- phase --> statement-breakpoint DROP TABLE items CASCADE;", "DROP TABLE"],
    [
      "COMMENT ON TABLE items IS 'x'; -- phase --> statement-breakpoint DROP TABLE items CASCADE;",
      "DROP TABLE",
    ],
    ["COMMENT ON TABLE items IS 'x'; -- note\rDROP TABLE items;", "DROP TABLE"],
    // 2. DO blocks and dynamic SQL.
    ["DO $$ BEGIN ALTER TABLE items DROP note; END $$;", "DO"],
    ["DO $$ BEGIN EXECUTE 'DROP ' || 'TABLE items CASCADE'; END $$;", "DO"],
    ["EXECUTE drop_items;", "EXECUTE"],
    // 3. Changes the previous release's inserts depend on.
    ["ALTER TABLE items ALTER COLUMN id DROP DEFAULT;", "ALTER TABLE ... ALTER COLUMN"],
    ["ALTER TABLE items ALTER COLUMN seq DROP IDENTITY;", "ALTER TABLE ... ALTER COLUMN"],
    ["ALTER TABLE claims DROP CONSTRAINT claims_item_unique;", "ALTER TABLE ... DROP CONSTRAINT"],
    // 4. New constraints that can reject the previous release's writes.
    ['ALTER TABLE items ADD CONSTRAINT "u" UNIQUE ("title");', "ALTER TABLE ... ADD UNIQUE"],
    [
      'ALTER TABLE items ADD CONSTRAINT "c" CHECK (price_cents < 100);',
      "ALTER TABLE ... ADD CHECK",
    ],
    [
      'ALTER TABLE items ADD CONSTRAINT "c" CHECK (price_cents < 100) NOT VALID;',
      "ALTER TABLE ... ADD CHECK",
    ],
    [
      'ALTER TABLE items ADD CONSTRAINT "fk" FOREIGN KEY ("list_id") REFERENCES "lists"("id");',
      "ALTER TABLE ... ADD FOREIGN KEY",
    ],
    [
      'ALTER TABLE items ADD CONSTRAINT "fk" FOREIGN KEY ("list_id") REFERENCES "lists"("id") NOT VALID;',
      "ALTER TABLE ... ADD FOREIGN KEY",
    ],
    ['CREATE UNIQUE INDEX "t" ON "items" ("title");', "CREATE UNIQUE INDEX"],
    // 5. NOT NULL columns the previous release's inserts leave empty.
    ["ALTER TABLE items ADD COLUMN generated text NOT NULL;", "ALTER TABLE ... ADD COLUMN"],
    [
      "ALTER TABLE items ADD COLUMN source text DEFAULT NULL NOT NULL;",
      "ALTER TABLE ... ADD COLUMN",
    ],
    // 6. Statements that remove or rewrite existing data.
    ["DROP SCHEMA public CASCADE;", "DROP SCHEMA"],
    ["ALTER TABLE items SET SCHEMA archive;", "ALTER TABLE ... SET SCHEMA"],
    ["TRUNCATE items;", "TRUNCATE"],
    ["DELETE FROM items;", "DELETE FROM"],
    ["UPDATE items SET note = NULL;", "UPDATE"],
  ])("fails %s", (sql, kind) => {
    const { errors } = check(sql);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join("\n")).toContain(`: ${kind}: `);
    expect(errors[errors.length - 1]).toMatch(
      /^drizzle\/0002_new\.sql:1: .+: .+\. A "-- contract: <reason>" comment line allows it after review\.$/,
    );
  });

  it("fails a journal entry that repeats an applied tag (7)", () => {
    const head = base();
    head.set(
      JOURNAL,
      journal([...BASE_ENTRIES, { ...entry(2, "0001_more"), when: 1_900_000_000_000 }]),
    );
    expect(checkMigrations(base(), head).errors).toEqual([
      'drizzle/meta/_journal.json: duplicate tag "0001_more".',
      "drizzle/meta/_journal.json: new entry 2 (0001_more) points at drizzle/0001_more.sql, which the merge base already has; drizzle would run it again.",
    ]);
  });

  it("fails a duplicate idx", () => {
    const head = withMigration('CREATE INDEX "n" ON "items" ("note");');
    head.set(JOURNAL, journal([...BASE_ENTRIES, { ...entry(2, "0002_new"), idx: 1 }]));
    expect(checkMigrations(base(), head).errors).toEqual([
      "drizzle/meta/_journal.json: duplicate idx 1.",
      "drizzle/meta/_journal.json: entry 2 (0002_new) has idx 1.",
    ]);
  });
});

describe("checkMigrations: only known-safe expand steps pass", () => {
  it.each([
    'CREATE TABLE "t" ("id" uuid PRIMARY KEY NOT NULL, "n" integer NOT NULL, CONSTRAINT "c" CHECK ("n" > 0));',
    "CREATE TYPE \"public\".\"mood\" AS ENUM('happy', 'sad');",
    'CREATE TYPE "pair" AS ("a" integer, "b" text);',
    'CREATE SCHEMA "archive";',
    'CREATE SCHEMA IF NOT EXISTS "archive";',
    'CREATE INDEX "items_note_idx" ON "items" USING btree ("note");',
    'CREATE INDEX CONCURRENTLY IF NOT EXISTS "i" ON ONLY "items" ("note") INCLUDE ("id") WHERE "note" IS NOT NULL;',
    'CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA "public";',
    "ALTER TYPE \"member_kind\" ADD VALUE 'teen';",
    "ALTER TYPE \"member_kind\" ADD VALUE IF NOT EXISTS 'teen' AFTER 'kid';",
    'ALTER TABLE "items" ADD COLUMN "rank" integer;',
    'ALTER TABLE "items" ADD "rank" numeric(10, 2) NULL;',
    'ALTER TABLE "items" ADD COLUMN "done" boolean DEFAULT false NOT NULL;',
    'ALTER TABLE "items" ADD COLUMN "tags" jsonb DEFAULT \'[]\'::jsonb NOT NULL;',
    'ALTER TABLE "items" ADD COLUMN "at" timestamp with time zone DEFAULT now() NOT NULL;',
    'ALTER TABLE "items" ADD COLUMN "seq" bigint NOT NULL GENERATED BY DEFAULT AS IDENTITY (sequence name "s" START WITH 1);',
    'ALTER TABLE "items" ADD COLUMN "k" "member_kind" GENERATED ALWAYS AS (\'adult\'::member_kind) STORED NOT NULL;',
    'ALTER TABLE "items" ADD COLUMN "list2" uuid REFERENCES "lists"("id") ON DELETE cascade;',
    'ALTER TABLE "items" ALTER COLUMN "note" DROP NOT NULL;',
    'ALTER TABLE "items" ALTER "note" SET DEFAULT \'\';',
    'ALTER TABLE "items" DROP CONSTRAINT "items_url_http";',
    'ALTER TABLE "items" DROP CONSTRAINT IF EXISTS "items_url_http";',
    [
      'CREATE TABLE "t" ("id" uuid NOT NULL, "item_id" uuid NOT NULL);',
      'ALTER TABLE "t" ADD CONSTRAINT "t_pk" PRIMARY KEY ("id");',
      'ALTER TABLE "t" ADD CONSTRAINT "t_c" CHECK ("id" IS NOT NULL);',
      'ALTER TABLE "t" ADD CONSTRAINT "t_u" UNIQUE ("item_id");',
      'ALTER TABLE "t" ADD CONSTRAINT "t_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;',
      'ALTER TABLE "t" ADD COLUMN "n" integer NOT NULL;',
      'CREATE UNIQUE INDEX "t_item" ON "t" ("item_id");',
    ].join("--> statement-breakpoint\n"),
    [
      'ALTER TABLE "items" ADD COLUMN "by" uuid;',
      'ALTER TABLE "items" ADD COLUMN "by_kind" "member_kind" GENERATED ALWAYS AS (\'adult\'::member_kind) STORED NOT NULL;',
      'ALTER TABLE "items" ADD CONSTRAINT "items_by_fk" FOREIGN KEY ("by","family_id","by_kind") REFERENCES "public"."members"("id","family_id","kind");',
      'ALTER TABLE "items" ADD CONSTRAINT "items_by_u" UNIQUE ("by", "id");',
    ].join("\n"),
    'ALTER TABLE "items" ADD COLUMN "n" bigint;\nUPDATE "items" SET "n" = "r"."n" FROM (SELECT "id", row_number() OVER (ORDER BY "id") AS "n" FROM "items") AS "r" WHERE "items"."id" = "r"."id";',
    "COMMENT ON COLUMN \"items\".\"note\" IS 'DROP TABLE items; it''s fine';",
    'ALTER TABLE "items" ADD COLUMN "a" text, ADD COLUMN "b" text, ALTER COLUMN "note" DROP NOT NULL;',
    '-- just a comment\nALTER TABLE "items" ADD COLUMN "a" text;--> statement-breakpoint\n',
  ])("passes %s", (sql) => {
    expect(check(sql).errors).toEqual([]);
  });

  it.each([
    // Multi-action ALTER TABLE: every action must be allowed.
    ['ALTER TABLE "items" ADD COLUMN "a" text, DROP COLUMN "note";', "ALTER TABLE ... DROP COLUMN"],
    // NOT NULL needs a provably non-null default or generated value.
    [
      'ALTER TABLE "items" ADD COLUMN "n" integer DEFAULT 1 + NULL NOT NULL;',
      "ALTER TABLE ... ADD COLUMN",
    ],
    [
      'ALTER TABLE "items" ADD COLUMN "n" text GENERATED ALWAYS AS ("note") STORED NOT NULL;',
      "ALTER TABLE ... ADD COLUMN",
    ],
    [
      'ALTER TABLE "items" ADD COLUMN "n" integer CHECK ("n" IS NOT NULL);',
      "ALTER TABLE ... ADD COLUMN",
    ],
    ['ALTER TABLE "items" ADD COLUMN "n" integer DEFAULT 0 UNIQUE;', "ALTER TABLE ... ADD COLUMN"],
    // IF NOT EXISTS may find an existing table or column, so it doesn't count as new.
    [
      'CREATE TABLE IF NOT EXISTS "items" ("id" uuid);\nALTER TABLE "items" ADD CONSTRAINT "c" CHECK (true);',
      "ALTER TABLE ... ADD CHECK",
    ],
    [
      'ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "note" text;\nUPDATE "items" SET "note" = \'x\';',
      "UPDATE",
    ],
    // A FOREIGN KEY whose new column is not NULL for old writes, or MATCH FULL.
    [
      'ALTER TABLE "items" ADD COLUMN "b" uuid;\nALTER TABLE "items" ADD FOREIGN KEY ("b", "list_id") REFERENCES "x"("a", "b") MATCH FULL;',
      "ALTER TABLE ... ADD FOREIGN KEY",
    ],
    // Not on the list.
    ["CREATE FUNCTION f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;", "CREATE FUNCTION"],
    [
      "CREATE OR REPLACE FUNCTION f() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;",
      "CREATE OR REPLACE FUNCTION",
    ],
    ['DROP INDEX "items_list_idx";', "DROP INDEX"],
    ['ALTER TABLE "items" RENAME CONSTRAINT "a" TO "b";', "ALTER TABLE ... RENAME CONSTRAINT"],
    ['DROP VIEW "v";', "DROP VIEW"],
    ['CREATE TABLE "t" AS SELECT * FROM "items";', "CREATE TABLE"],
    ["CREATE EXTENSION pg_trgm;", "CREATE EXTENSION"],
    ["SELECT 1;", "SELECT"],
  ])("fails %s", (sql, kind) => {
    expect(kinds(sql)).toContain(kind);
    expect(check(sql).errors.length).toBeGreaterThan(0);
  });

  it("fails dropping a constraint the snapshot doesn't show as a CHECK", () => {
    expect(kinds('ALTER TABLE "items" DROP CONSTRAINT "items_title_length";')).toEqual([
      "ALTER TABLE ... DROP CONSTRAINT",
    ]);
    // Without a previous snapshot there is no proof.
    expect(
      analyzeSql('ALTER TABLE "items" DROP CONSTRAINT "items_url_http";').findings,
    ).toHaveLength(1);
  });

  it("fails an enum value removed in the snapshot, whatever the SQL", () => {
    const head = withMigration(
      'COMMENT ON TABLE "items" IS NULL;',
      JSON.stringify({ enums: { "public.kind": { values: ["adult"] } } }),
    );
    head.set(
      "drizzle/meta/0001_snapshot.json",
      JSON.stringify({ enums: { "public.kind": { values: ["adult", "kid"] } } }),
    );
    const b = base();
    b.set("drizzle/meta/0001_snapshot.json", head.get("drizzle/meta/0001_snapshot.json")!);
    expect(checkMigrations(b, head).errors).toEqual([
      'drizzle/0002_new.sql: removed enum value: the snapshot drops public.kind.kid, which the previous release may still write. A "-- contract: <reason>" comment line allows it after review.',
    ]);
  });
});

describe("checkMigrations: the contract marker", () => {
  it("allows a breaking migration that says why, and reports each allowed statement", () => {
    const sql = [
      "-- contract: no deployed code reads items.note since #120",
      'ALTER TABLE "items" DROP COLUMN "note";',
    ].join("\n");
    const { errors, contracts } = check(sql);
    expect(errors).toEqual([]);
    expect(contracts).toEqual([
      {
        file: "drizzle/0002_new.sql",
        line: 1,
        reason: "no deployed code reads items.note since #120",
        allowed: [
          {
            kind: "ALTER TABLE ... DROP COLUMN",
            line: 2,
            reason: "not a known-safe expand step",
            excerpt: 'ALTER TABLE "items" DROP COLUMN "note"',
          },
        ],
      },
    ]);
  });

  it("needs a reason", () => {
    const { errors } = check('-- contract:\nDROP TABLE "items";');
    expect(errors).toEqual([
      'drizzle/0002_new.sql:1: "-- contract:" needs a reason.',
      expect.stringMatching(/^drizzle\/0002_new\.sql:2: DROP TABLE: /),
    ]);
  });

  it("must be a comment line of its own, not text in a string or after a statement", () => {
    for (const sql of [
      'COMMENT ON TABLE "items" IS \'\n-- contract: not a comment\';\nDROP TABLE "items";',
      'DROP TABLE "items"; -- contract: trailing',
      '/* -- contract: in a block comment */ DROP TABLE "items";',
    ]) {
      expect(check(sql).errors).toHaveLength(1);
    }
  });
});

describe("analyzeSql: splitting and lexing", () => {
  it("splits each file exactly as drizzle-orm's migrator does", () => {
    const root = fileURLToPath(new URL("../drizzle", import.meta.url));
    const migrations = readMigrationFiles({ migrationsFolder: root });
    const tags = JSON.parse(readFileSync(join(root, "meta", "_journal.json"), "utf8")).entries.map(
      (e: Entry) => e.tag,
    );
    expect(migrations).toHaveLength(tags.length);
    tags.forEach((tag: string, k: number) => {
      const sql = readFileSync(join(root, `${tag}.sql`), "utf8");
      expect(drizzleChunks(sql).map((c) => c.text)).toEqual(migrations[k].sql);
    });
    // A breakpoint inside a comment or a string still splits, as it does in drizzle.
    expect(
      drizzleChunks("SELECT 1; -- a --> statement-breakpoint DROP x").map((c) => c.text),
    ).toEqual(["SELECT 1; -- a ", " DROP x"]);
  });

  it("ignores keywords inside comments, strings, dollar quotes and quoted identifiers", () => {
    const sql = `
      -- DROP TABLE "items";
      /* DROP COLUMN /* nested */ ALTER TABLE x DROP y */
      COMMENT ON TABLE "items" IS 'DROP TABLE items; it''s fine';
      COMMENT ON TABLE "items" IS E'don\\'t DROP TABLE';
      COMMENT ON TABLE "items" IS $body$ DROP TABLE "items"; $body$;
      CREATE TABLE "drop table" ("set not null" text, "DROP" integer);
    `;
    expect(kinds(sql)).toEqual([]);
  });

  it("ends a -- comment at \\r as well as \\n", () => {
    expect(kinds("-- note\rDROP TABLE items")).toEqual(["DROP TABLE"]);
    expect(kinds("-- note\r\nDROP TABLE items")).toEqual(["DROP TABLE"]);
  });

  it("reports each failing statement with its line", () => {
    const sql = [
      'ALTER TABLE "items" ADD COLUMN "a" text;--> statement-breakpoint',
      'ALTER TABLE "items" ADD COLUMN "b" text--> statement-breakpoint',
      'ALTER TABLE "items"',
      '  DROP COLUMN "c"; DROP TABLE "x"',
    ].join("\n");
    expect(analyzeSql(sql).findings).toEqual([
      {
        kind: "ALTER TABLE ... DROP COLUMN",
        line: 3,
        reason: "not a known-safe expand step",
        excerpt: 'ALTER TABLE "items" DROP COLUMN "c"',
      },
      {
        kind: "DROP TABLE",
        line: 4,
        reason: "not a known-safe expand step",
        excerpt: 'DROP TABLE "x"',
      },
    ]);
  });

  it("fails closed on an unterminated string, identifier, dollar quote or comment", () => {
    for (const sql of ["SELECT 'x", 'SELECT "x', "SELECT $a$ x $b$", "/* /* */ DROP TABLE x"]) {
      expect(() => analyzeSql(sql)).toThrow(/unterminated/);
      expect(check(sql).errors[0]).toMatch(/could not parse \(unterminated/);
    }
  });
});

describe("checkMigrations: history is append-only", () => {
  const OK = 'CREATE INDEX "n" ON "items" ("note");';

  it("passes when nothing changed", () => {
    expect(checkMigrations(base(), base())).toEqual({
      errors: [],
      contracts: [],
      newMigrations: [],
    });
  });

  it("fails an edited or removed migration or snapshot", () => {
    const head = base();
    head.set("drizzle/0001_more.sql", 'ALTER TABLE "items" ADD COLUMN "notes" text;');
    head.delete("drizzle/meta/0000_snapshot.json");
    expect(checkMigrations(base(), head).errors).toEqual([
      "drizzle/0001_more.sql: edited. Migration history is append-only; add a new migration.",
      "drizzle/meta/0000_snapshot.json: removed. Migration history is append-only.",
    ]);
  });

  it("fails an edited, removed or reordered journal entry", () => {
    for (const entries of [
      [BASE_ENTRIES[0], { ...BASE_ENTRIES[1], breakpoints: false }],
      [BASE_ENTRIES[0]],
      [BASE_ENTRIES[1], BASE_ENTRIES[0]],
    ]) {
      const head = base();
      head.set(JOURNAL, journal(entries));
      expect(checkMigrations(base(), head).errors.join("\n")).toMatch(
        /was edited, removed or reordered/,
      );
    }
  });

  it("fails a new entry drizzle would skip, or a migration missing from the journal", () => {
    const head = withMigration(OK);
    head.set(JOURNAL, journal([...BASE_ENTRIES, { ...entry(2, "0002_new"), when: 1 }]));
    head.set("drizzle/0003_orphan.sql", OK);
    expect(checkMigrations(base(), head).errors).toEqual([
      "drizzle/0003_orphan.sql: not in drizzle/meta/_journal.json, so drizzle would never apply it.",
      expect.stringMatching(/entry 2 \(0002_new\) has "when" 1, not after 0001_more's .* skip it/),
    ]);
  });
});

describe("the current drizzle/ history", () => {
  // Migrations that fail the allowlist if treated as new, each with the reason it was accepted and
  // the statement kinds that fail. Keep this to history: a new migration needs `-- contract:`.
  const EXEMPT = new Map<string, { reason: string; kinds: string[] }>([
    [
      "0001_kid_has_manager",
      {
        reason:
          "Shipped with 0000_init in the first release, so there was no previous release to break; a trigger function is never on the allowlist.",
        kinds: ["CREATE FUNCTION", "CREATE CONSTRAINT TRIGGER", "CREATE CONSTRAINT TRIGGER"],
      },
    ],
    [
      "0003_link_preview",
      {
        reason:
          "items_image_url_http checks only image_url, added nullable in the same migration; the previous release leaves it NULL, which passes the CHECK.",
        kinds: ["ALTER TABLE ... ADD CHECK"],
      },
    ],
    [
      "0005_claims_bought_chip_in",
      {
        reason:
          "The new UNIQUE includes claims.id, the primary key, so it cannot reject a row the primary key accepts.",
        kinds: ["ALTER TABLE ... ADD UNIQUE"],
      },
    ],
    [
      "0009_items_url_optional",
      {
        reason:
          "Re-adds items_url_http with an `url is null or` branch: looser than the CHECK it replaces, so every write the previous release makes still passes.",
        kinds: ["ALTER TABLE ... ADD CHECK"],
      },
    ],
  ]);

  it("passes with every migration treated as new, apart from the listed exemptions", () => {
    const root = fileURLToPath(new URL("../drizzle", import.meta.url));
    const head = new Map<string, string>();
    for (const name of readdirSync(root)) {
      if (name.endsWith(".sql"))
        head.set(`drizzle/${name}`, readFileSync(join(root, name), "utf8"));
    }
    for (const name of readdirSync(join(root, "meta"))) {
      head.set(`drizzle/meta/${name}`, readFileSync(join(root, "meta", name), "utf8"));
    }
    const empty = new Map([[JOURNAL, journal([])]]);
    const { errors, newMigrations } = checkMigrations(empty, head);
    expect(newMigrations.length).toBeGreaterThanOrEqual(10);
    const byTag = new Map<string, string[]>();
    for (const e of errors) {
      const tag = e.match(/^drizzle\/([^.]+)\.sql:\d+: (.+?): /);
      expect(tag, e).not.toBeNull();
      byTag.set(tag![1], [...(byTag.get(tag![1]) ?? []), tag![2]]);
    }
    expect(Object.fromEntries(byTag)).toEqual(
      Object.fromEntries([...EXEMPT].map(([tag, { kinds }]) => [tag, kinds])),
    );
  });
});
