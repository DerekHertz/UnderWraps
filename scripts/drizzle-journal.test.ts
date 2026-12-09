import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const drizzle = fileURLToPath(new URL("../drizzle/", import.meta.url));
const journal: { entries: { idx: number; tag: string }[] } = JSON.parse(
  readFileSync(`${drizzle}meta/_journal.json`, "utf8"),
);
const sqlFiles = readdirSync(drizzle)
  .filter((name) => name.endsWith(".sql"))
  .sort();

describe("drizzle journal", () => {
  it("has an entry for every drizzle/*.sql file", () => {
    const tags = new Set(journal.entries.map((e) => e.tag));
    expect(sqlFiles.filter((name) => !tags.has(name.slice(0, -".sql".length)))).toEqual([]);
  });

  it("points every entry at an existing drizzle/<tag>.sql file", () => {
    const files = new Set(sqlFiles);
    expect(journal.entries.filter((e) => !files.has(`${e.tag}.sql`)).map((e) => e.tag)).toEqual([]);
  });

  it("numbers entries 0, 1, 2, … in order", () => {
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, k) => k));
  });

  it("starts each tag with its zero-padded idx", () => {
    for (const e of journal.entries)
      expect(e.tag).toMatch(new RegExp(`^${String(e.idx).padStart(4, "0")}_`));
  });
});
