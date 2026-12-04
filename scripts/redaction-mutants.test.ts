import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MUTANTS, SUITES, mutate, mutationEnvironment, verdict } from "./redaction-mutants.mjs";

const root = join(__dirname, "..");
const edits = MUTANTS.flatMap((m) => m.edits);

describe("redaction mutants", () => {
  it.each(edits)("still apply to $file: $find", (edit) => {
    const source = readFileSync(join(root, edit.file), "utf8");
    expect(mutate(source, edit)).not.toBe(source);
  });

  it("refuse an anchor that is gone or ambiguous", () => {
    const edit = { file: "x.ts", find: "ne(a, b)", replace: "true" };
    expect(() => mutate("where(eq(a, b))", edit)).toThrow("occurs 0 times in x.ts");
    expect(() => mutate("ne(a, b) || ne(a, b)", edit)).toThrow("occurs 2 times in x.ts");
    expect(mutate("where(ne(a, b))", edit)).toBe("where(true)");
  });

  it("name only suites the runner runs", () => {
    for (const m of MUTANTS) for (const suite of m.killedBy) expect(SUITES).toContain(suite);
  });

  const killed = MUTANTS.map((m) => ({
    id: m.id,
    exitCode: 1,
    failedSuites: m.killedBy,
    failedTests: m.fails,
  }));
  const control = { id: "control", exitCode: 0, failedSuites: [], failedTests: [] };

  it("pass when the control is green and every mutant fails its suites", () => {
    expect(verdict([control, ...killed])).toEqual([]);
  });

  it("fail when a mutant survives", () => {
    const [first, ...rest] = killed;
    const survived = { ...first, exitCode: 0, failedSuites: [] };
    expect(verdict([control, survived, ...rest])).toEqual([
      `${first.id}: survived (${MUTANTS[0].why})`,
      `${first.id}: ${MUTANTS[0].killedBy.join(", ")} did not fail`,
    ]);
  });

  it("fail when a mutant is killed by the wrong suite only", () => {
    const [first, ...rest] = killed;
    const elsewhere = { ...first, failedSuites: ["src/lists/listView.test.ts"] };
    expect(verdict([control, elsewhere, ...rest])).toEqual([
      `${first.id}: ${MUTANTS[0].killedBy.join(", ")} did not fail`,
    ]);
  });

  it("refuses a suite-loading error that never reaches the expected assertion", () => {
    const [first, ...rest] = killed;
    expect(verdict([control, { ...first, failedTests: [] }, ...rest])).toEqual([
      `${first.id}: expected assertion did not fail: ${MUTANTS[0].fails[0]}`,
    ]);
  });

  it("strips every real database input without mutating the caller's environment", () => {
    const input = {
      DATABASE_URL: "must-not-reach-test",
      DATABASE_URL_UNPOOLED: "must-not-reach-test",
      TEST_POSTGRES_URL: "must-not-reach-test",
      GITHUB_ACTIONS: "true",
      KEEP: "kept",
    };
    expect(mutationEnvironment(input)).toEqual({ KEEP: "kept" });
    expect(input.TEST_POSTGRES_URL).toBe("must-not-reach-test");
  });

  it("strips every PG* variable, which node-postgres reads to pick a server", () => {
    const input = {
      PGHOST: "shared.example",
      PGPORT: "5432",
      PGDATABASE: "neondb",
      PGUSER: "neondb_owner",
      PGPASSWORD: "must-not-reach-test",
      PGSERVICE: "prod",
      PGSSLMODE: "require",
      PGOPTIONS: "-c search_path=x",
      PATH: "kept",
      NPGSQL: "kept, not a PG* name",
    };
    expect(mutationEnvironment(input)).toEqual({ PATH: "kept", NPGSQL: "kept, not a PG* name" });
  });

  it("fail when the unmutated suites already fail, or a mutant never ran", () => {
    const red = { ...control, exitCode: 1, failedSuites: ["src/db/claims.test.ts"] };
    expect(verdict([red, ...killed])[0]).toMatch(/^control: the unmutated suites fail/);
    expect(verdict([control, ...killed.slice(1)])).toEqual([`${killed[0].id}: never ran`]);
  });
});
