// Runs `pnpm test:redaction-mutants` end to end, so every `pnpm test` (and CI's Unit tests job)
// proves the redaction suites still fail when a claim leaks to its owner. PGlite only: the runner
// strips every real database input before it starts the suites.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MUTANTS } from "./redaction-mutants.mjs";

it(
  "the redaction suites pass unmutated and kill every mutant",
  () => {
    const run = spawnSync(process.execPath, [join(__dirname, "redaction-mutation.mjs")], {
      cwd: join(__dirname, ".."),
      encoding: "utf8",
    });
    const output = `${run.stdout}\n${run.stderr}`;
    expect(output).toMatch(/^control\s+exit 0\s+failing suites: none$/m);
    for (const mutant of MUTANTS) {
      expect(output).toMatch(new RegExp(`^${mutant.id}\\s+exit 1\\s+failing suites: \\S`, "m"));
    }
    expect(output).toContain(
      `redaction mutants: PASS - control green, ${MUTANTS.length}/${MUTANTS.length} mutants killed`,
    );
    expect(MUTANTS).toHaveLength(4);
    expect(run.status, output).toBe(0);
  },
  5 * 60_000,
);
