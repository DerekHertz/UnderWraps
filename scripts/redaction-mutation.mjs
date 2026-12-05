// `pnpm test:redaction-mutants`: proves the redaction suites catch a claim leaking to its owner.
// Copies the working tree (uncommitted edits included, ignored files left out) to a scratch folder
// in the OS temp dir, runs the suites there unmutated and once per mutant (scripts/redaction-
// mutants.mjs), deletes the folder, and exits 0 only when the control passes and every mutant is
// killed. The checkout is only read: the suites run on one worker with Vitest's caches off.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { MUTANTS, SUITES, mutate, mutationEnvironment, verdict } from "./redaction-mutants.mjs";

const root = path.resolve(import.meta.dirname, "..");

function git(...args) {
  const out = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr}`);
  return out.stdout.split("\0").filter(Boolean);
}

const work = mkdtempSync(path.join(tmpdir(), "gift-app-mutants-"));
const modules = path.join(work, "node_modules");
const runs = [];

try {
  for (const file of git("ls-files", "-z", "--cached", "--others", "--exclude-standard")) {
    const from = path.join(root, file);
    if (!existsSync(from)) continue; // deleted in the working tree
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    copyFileSync(from, path.join(work, file));
  }
  symlinkSync(path.join(root, "node_modules"), modules, "junction");

  const touched = [...new Set(MUTANTS.flatMap((m) => m.edits.map((e) => e.file)))];
  const pristine = Object.fromEntries(
    touched.map((f) => [f, readFileSync(path.join(work, f), "utf8")]),
  );

  for (const { id, edits } of [{ id: "control", edits: [] }, ...MUTANTS]) {
    const text = { ...pristine };
    for (const edit of edits) text[edit.file] = mutate(text[edit.file], edit);
    for (const [file, contents] of Object.entries(text)) {
      writeFileSync(path.join(work, file), contents);
    }

    const report = path.join(work, `mutant-${id}.json`);
    const env = mutationEnvironment(process.env);
    const vitest = spawnSync(
      process.execPath,
      [
        path.join(root, "node_modules", "vitest", "vitest.mjs"),
        "run",
        ...SUITES,
        // One worker: the outer `pnpm test` already runs its own. No results cache or module cache:
        // node_modules is the checkout's (linked above), so either would write into it.
        "--maxWorkers=1",
        "--no-cache",
        "--no-fsModuleCache",
        "--reporter=json",
        `--outputFile=${report}`,
      ],
      { cwd: work, env, encoding: "utf8" },
    );
    const json = existsSync(report) ? JSON.parse(readFileSync(report, "utf8")) : null;
    const failed = (json?.testResults ?? []).filter((r) => r.status !== "passed");
    const failedSuites = failed.map((r) => path.relative(work, r.name).split(path.sep).join("/"));
    const failedTests = failed.flatMap((r) =>
      r.assertionResults.filter((a) => a.status === "failed").map((a) => a.fullName),
    );
    runs.push({ id, exitCode: vitest.status ?? 1, failedSuites, failedTests });
    console.log(
      `${id.padEnd(12)} exit ${vitest.status}  failing suites: ${failedSuites.join(", ") || "none"}`,
    );
    for (const name of failedTests) console.log(`${" ".repeat(14)}- ${name}`);
    if (!json) console.log(vitest.stdout.slice(-2000), vitest.stderr.slice(-2000));
  }
} finally {
  // Drop the link first, so nothing below can reach the checkout's node_modules.
  if (existsSync(modules)) unlinkSync(modules);
  if (
    path.dirname(path.resolve(work)) !== path.resolve(tmpdir()) ||
    !path.basename(work).startsWith("gift-app-mutants-")
  ) {
    throw new Error(`refusing to clean unexpected mutation directory: ${work}`);
  }
  rmSync(work, { recursive: true, force: true });
}

const problems = verdict(runs);
console.log(
  problems.length === 0
    ? `\nredaction mutants: PASS - control green, ${MUTANTS.length}/${MUTANTS.length} mutants killed`
    : `\nredaction mutants: FAIL\n${problems.map((p) => `  - ${p}`).join("\n")}`,
);
process.exit(problems.length === 0 ? 0 : 1);
