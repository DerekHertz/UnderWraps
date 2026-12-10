import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  CI_PIN,
  CommitStatus,
  DID_NOT_FINISH,
  GATE_REPO,
  INSTALL,
  OWNED,
  PG_HOST,
  ProcessTree,
  Processes,
  Refusal,
  STATUS_CONTEXT,
  ThrowawayPostgres,
  acquireLock,
  addCheckout,
  checkHead,
  checkOwned,
  checkWorkRoot,
  cleanPath,
  gateEnv,
  gatePlan,
  gateSpawn,
  gateSpawnSync,
  ghRunner,
  gitRunner,
  githubRepo,
  finalStatus,
  lockName,
  parseArgs,
  parseListeners,
  pgStartArgs,
  pgTool,
  pgUrl,
  portHolders,
  processInfo,
  prepareWorkRoot,
  removeCheckout,
  resolveBase,
  redact,
  resolveCommit,
  runStep,
  statusDescription,
  stepVars,
  summarize,
  toolDrift,
  withVars,
  workflowDrift,
} from "./merge-gate-lib.mjs";

const root = join(__dirname, "..");
const read = (file: string) => fs.readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");
const ci = read(".github/workflows/ci.yml");
const setup = read(".github/actions/setup/action.yml");
const onWindows = process.platform === "win32";
/** The cleaned env every gate spawn needs, for a test's own throwaway folder. */
const testEnv = () => gateEnv(process.env, { tmpDir: os.tmpdir() });

/** ci.yml with job `name`'s block (up to the next blank line) changed by `edit`. */
function withJob(name: string, edit: (block: string) => string) {
  const start = ci.indexOf(`\n  ${name}:\n`);
  const end = ci.indexOf("\n\n", start);
  if (start < 0 || end < 0) throw new Error(`no job ${name}`);
  return ci.slice(0, start + 1) + edit(ci.slice(start + 1, end)) + ci.slice(end);
}

/** ci.yml with `find` replaced once; throws if the anchor is gone, so a test can't go stale. */
function edited(find: string, replace: string, text = ci) {
  if (!text.includes(find)) throw new Error(`no longer contains ${find}`);
  return text.replace(find, replace);
}

/** Folders and processes a test made, removed after it. */
const made: string[] = [];
const started: number[] = [];
afterEach(() => {
  for (const pid of started.splice(0)) {
    if (onWindows) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else {
      try {
        process.kill(pid);
      } catch {}
    }
  }
  for (const dir of made.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
function tempDir() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(join(os.tmpdir(), "gate-test-")));
  made.push(dir);
  return dir;
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** The exit code of a process the no-writes preload stopped. */
const BLOCKED = 99;
/**
 * Node flags that preload a module making every filesystem write and child process exit BLOCKED
 * before it happens, so a test can run the real script on a path outside its temp folder and prove
 * the script refused without writing anything.
 */
function noWrites() {
  const file = join(tempDir(), "no-writes.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const block = (what, arg) => {
  fs.writeSync(2, "NO-WRITES: " + what + " " + String(arg) + "\\n");
  process.exit(${BLOCKED});
};
const writers = ["mkdir", "mkdtemp", "writeFile", "appendFile", "rm", "rmdir", "unlink", "rename",
  "copyFile", "cp", "symlink", "link", "truncate", "chmod", "utimes"];
for (const name of writers) {
  for (const n of [name, name + "Sync"]) if (typeof fs[n] === "function") fs[n] = (a) => block("fs." + n, a);
  if (typeof fs.promises[name] === "function") fs.promises[name] = async (a) => block("fs.promises." + name, a);
}
fs.createWriteStream = (a) => block("fs.createWriteStream", a);
const readOnly = (flags) => flags === undefined || flags === "r" || flags === "rs" || flags === 0;
for (const n of ["open", "openSync"]) {
  const real = fs[n];
  fs[n] = (p, flags, ...rest) => (readOnly(flags) ? real(p, flags, ...rest) : block("fs." + n, p));
}
const realOpen = fs.promises.open;
fs.promises.open = (p, flags, ...rest) =>
  readOnly(flags) ? realOpen(p, flags, ...rest) : block("fs.promises.open", p);
for (const n of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) {
  cp[n] = (a) => block("child_process." + n, a);
}
syncBuiltinESMExports();
`,
  );
  return ["--import", pathToFileURL(file).href];
}
/** A node process that idles for `ms`, started outside the gate's tracking. */
function idler(ms: number, ...extra: string[]) {
  const child = spawn(process.execPath, ["-e", `setTimeout(() => {}, ${ms})`, ...extra], {
    stdio: "ignore",
  });
  started.push(child.pid!);
  return child;
}

describe("merge gate: CI steps (1, 2)", () => {
  it("pins exactly what ci.yml and the setup action run", () => {
    expect(workflowDrift(ci, setup)).toEqual([]);
    expect(gatePlan().map((s: { id: string }) => s.id)).toEqual([
      "install",
      "check:agent-rules",
      "lint",
      "format:check",
      "typecheck",
      "check:migrations",
      "test",
      "browsers",
      "test:e2e",
    ]);
    expect(gatePlan()[0].command).toBe(INSTALL);
  });

  it("pins the Migration guard job: full-history checkout, its command and base ref", () => {
    const job = CI_PIN.find((j) => j.job === "migrations");
    expect(job).toMatchObject({
      if: "github.event_name == 'pull_request' && github.event.pull_request.draft != true",
      runsOn: "ubuntu-latest",
    });
    expect(job?.steps?.map((s) => s.step)).toEqual([
      { uses: "actions/checkout", with: { "fetch-depth": 0 } },
      { uses: "./.github/actions/setup" },
      {
        run: "pnpm check:migrations",
        env: { MIGRATIONS_BASE_REF: "origin/${{ github.base_ref }}" },
      },
    ]);
    expect(CI_PIN.map((j) => j.job)).toEqual([
      "lint",
      "typecheck",
      "unit",
      "migrations",
      "e2e",
      "verify",
    ]);
  });

  it("runs check:migrations after the static checks and before the unit tests, base ref set", () => {
    const plan = gatePlan();
    const ids = plan.map((s: { id: string }) => s.id);
    const at = ids.indexOf("check:migrations");
    expect(at).toBeGreaterThan(ids.indexOf("typecheck"));
    expect(at).toBeGreaterThan(ids.indexOf("format:check"));
    expect(at).toBeLessThan(ids.indexOf("test"));
    expect(plan[at]).toEqual({
      id: "check:migrations",
      job: "migrations",
      command: "pnpm check:migrations",
      dbEnv: [],
      baseEnv: ["MIGRATIONS_BASE_REF"],
      timeoutMs: 5 * 60_000,
    });
    const base = "b".repeat(40);
    expect(stepVars(plan[at], { baseRef: base })).toEqual({ MIGRATIONS_BASE_REF: base });
    expect(() => stepVars(plan[at], {})).toThrow(/base ref/);
    const test = plan[ids.indexOf("test")];
    expect(stepVars(test, { baseRef: base, dbUrl: "postgres://x" })).toEqual({
      TEST_POSTGRES_URL: "postgres://x",
    });
    for (const s of plan.filter(
      (p: { id: string }) => !["test", "check:migrations"].includes(p.id),
    )) {
      expect(stepVars(s, { baseRef: base })).toEqual({});
    }
  });

  it.each([
    [
      "a changed command",
      edited("- run: pnpm check:migrations\n", "- run: pnpm check:migrations x\n"),
    ],
    ["a shallow checkout", edited("fetch-depth: 0", "fetch-depth: 1")],
    [
      "a checkout without inputs",
      withJob("migrations", (b) => edited("        with:\n          fetch-depth: 0\n", "", b)),
    ],
    [
      "another base ref",
      edited("MIGRATIONS_BASE_REF: origin/${{ github.base_ref }}", "MIGRATIONS_BASE_REF: origin/x"),
    ],
    [
      "on pushes too",
      edited(
        "if: github.event_name == 'pull_request' && github.event.pull_request.draft != true",
        "if: github.event.pull_request.draft != true",
      ),
    ],
    [
      "a dropped step",
      withJob("migrations", (b) =>
        edited("      - run: pnpm check:migrations\n", "      - run: echo skipped\n", b),
      ),
    ],
  ])("reports drift in the Migration guard job: %s", (_name, text) => {
    expect(workflowDrift(ci, setup)).toEqual([]);
    const drift = workflowDrift(text, setup);
    expect(drift.length).toBeGreaterThan(0);
    expect(drift.every((p: string) => p.startsWith("migrations"))).toBe(true);
  });

  const step = "      - run: pnpm test\n";
  it.each([
    ["a new step", edited(step, `${step}      - run: pnpm verify\n`)],
    ["a step with arguments", edited(step, `${step}      - run: pnpm audit --audit-level high\n`)],
    ["a node -e step", edited(step, `${step}      - run: node -e "process.exit(0)"\n`)],
    ["a pnpm exec step", edited(step, `${step}      - run: pnpm exec tsc --noEmit\n`)],
    ["a step-level env", edited(step, `${step.trimEnd()}\n        env:\n          FOO: bar\n`)],
    ["a working-directory", edited(step, `${step.trimEnd()}\n        working-directory: app\n`)],
    ["a step-level if", edited(step, `${step.trimEnd()}\n        if: false\n`)],
    [
      "checkout inputs (a nested path)",
      withJob("unit", (b) =>
        edited(
          "      - uses: actions/checkout@v7\n",
          "      - uses: actions/checkout@v7\n        with:\n          path: nested\n",
          b,
        ),
      ),
    ],
    ["a changed job env value", edited("@localhost:5432/postgres", "@localhost:5432/other")],
    ["a workflow-level env", edited("jobs:\n", "env:\n  NODE_OPTIONS: --x\n\njobs:\n")],
    [
      "job defaults",
      edited(
        "    timeout-minutes: 10\n",
        "    timeout-minutes: 10\n    defaults:\n      run:\n        working-directory: app\n",
      ),
    ],
    ["a renamed script", edited("- run: pnpm lint\n", "- run: pnpm lint:ci\n")],
    ["a dropped step", edited("      - run: pnpm format:check\n", "")],
    ["a renamed job", edited("  unit:\n", "  units:\n")],
    [
      "a new job",
      edited(
        "  lint:\n",
        "  audit:\n    runs-on: x\n    steps:\n      - run: pnpm audit\n  lint:\n",
      ),
    ],
    [
      "no Postgres service",
      edited("    services:\n      postgres:\n", "    services:\n      mysql:\n"),
    ],
    ["another env name", edited("      TEST_POSTGRES_URL:", "      OTHER_URL:")],
    ["verify on pull requests", edited("    if: github.event_name == 'push'\n", "")],
    ["e2e without browsers", ci.replaceAll("playwright install", "playwright nothing")],
    ["a newer Postgres image", edited("image: postgres:17", "image: postgres:18")],
    ["changed service options", edited("--health-retries 30", "--health-retries 1")],
    ["a changed service port", edited("- 5432:5432", "- 5433:5432")],
    [
      "another runner",
      withJob("typecheck", (b) => edited("runs-on: ubuntu-latest", "runs-on: windows-latest", b)),
    ],
    ["a null job", withJob("unit", () => "  unit: null")],
    ["a job that is a string", withJob("e2e", () => "  e2e: x")],
    ["invalid YAML", edited("jobs:\n", "jobs:\n  - [\n")],
    ["an empty workflow", ""],
  ])("reports drift: %s", (_name, text) => {
    expect(workflowDrift(text, setup)).not.toEqual([]);
  });

  it("reports drift in the setup action's install", () => {
    expect(workflowDrift(ci, edited(INSTALL, "pnpm install", setup))).not.toEqual([]);
    expect(workflowDrift(ci, "")).not.toEqual([]);
  });

  it("withJob changes only the job it edits", () => {
    expect(
      workflowDrift(
        withJob("unit", (b) => b),
        setup,
      ),
    ).toEqual([]);
  });

  it.each([
    ["a Node version", edited("node-version-file: .nvmrc", "node-version: 24", setup)],
    ["a Node version file", edited("node-version-file: .nvmrc", "node-version-file: x", setup)],
    [
      "a pnpm version",
      edited(
        '    - uses: pnpm/action-setup@v6 # version comes from package.json "packageManager"\n',
        "    - uses: pnpm/action-setup@v6\n      with:\n        version: 9\n",
        setup,
      ),
    ],
  ])("reports drift in what the setup action installs: %s", (_name, text) => {
    expect(workflowDrift(ci, text)).not.toEqual([]);
  });

  it("pins the Node and pnpm that CI installs and checks the local ones", () => {
    const files = { nvmrc: read(".nvmrc"), packageJson: read("package.json") };
    const local = { node: "v22.23.5", pnpm: "12.23.0" };
    expect(toolDrift(files, local)).toEqual([]);
    expect(toolDrift({ ...files, nvmrc: "24\n" }, local)).not.toEqual([]);
    const pm = (v: string) => JSON.stringify({ packageManager: v });
    expect(toolDrift({ ...files, packageJson: pm("pnpm@11.0.0") }, local)).not.toEqual([]);
    expect(toolDrift({ ...files, packageJson: "{" }, local)).not.toEqual([]);
    expect(toolDrift(files, { ...local, node: "v24.1.0" })).not.toEqual([]);
    expect(toolDrift(files, { ...local, pnpm: "11.0.0" })).not.toEqual([]);
    expect(toolDrift(files, { node: null, pnpm: null })).not.toEqual([]);
  });

  it("refuses a plan that leaves a required job without a step", () => {
    const noRuns = CI_PIN.map((job) => ({
      ...job,
      steps: job.steps?.filter((s) => s.gate !== "run"),
    }));
    expect(() => gatePlan(noRuns)).toThrow(/no step/);
  });

  it("fails when a planned step has no result (install alone is not a pass)", () => {
    const install = { id: "install", exitCode: 0, ms: 1000 };
    expect(summarize([install], ["install", "lint"]).exitCode).toBe(1);
    expect(summarize([install], ["install", "lint"]).lines).toContain("FAIL  lint     not run");
  });
});

// Real git repos and worktrees: slow on Windows under a full parallel run.
describe("merge gate: commit identity (3)", { timeout: 60_000 }, () => {
  const ident = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
  const g = (cwd: string, ...args: string[]) => {
    const r = spawnSync("git", [...ident, ...args], { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };

  /** origin (bare) at commit B, a clone whose origin/main is still A, and PR 7's head at B. */
  function repos() {
    const dir = tempDir();
    const origin = join(dir, "origin.git");
    g(dir, "init", "--quiet", "--bare", "-b", "main", origin);
    const work = join(dir, "work");
    g(dir, "clone", "--quiet", origin, work);
    g(work, "commit", "--quiet", "--allow-empty", "-m", "A");
    g(work, "push", "--quiet", "origin", "HEAD:main");
    const a = g(work, "rev-parse", "HEAD");
    const other = join(dir, "other");
    g(dir, "clone", "--quiet", origin, other);
    g(other, "commit", "--quiet", "--allow-empty", "-m", "B");
    g(other, "push", "--quiet", "origin", "HEAD:main", "HEAD:refs/pull/7/head");
    const b = g(other, "rev-parse", "HEAD");
    return { dir, work, a, b };
  }

  it("resolves a branch or PR on origin without a stale remote-tracking ref or FETCH_HEAD", () => {
    const { work, a, b } = repos();
    expect(g(work, "rev-parse", "origin/main")).toBe(a);
    const git = gitRunner(work, testEnv());
    expect(resolveCommit("origin/main", git)).toBe(b);
    expect(resolveCommit("main", git)).toBe(b);
    expect(resolveCommit("7", git)).toBe(b);
    expect(resolveCommit(a, git)).toBe(a);
    expect(fs.existsSync(join(work, ".git", "FETCH_HEAD"))).toBe(false);
    expect(g(work, "cat-file", "-t", b)).toBe("commit");
    expect(() => resolveCommit("no-such-branch", git)).toThrow(Refusal);
  });

  it("resolves the base branch on origin, fetching its history, never a stale origin/main", () => {
    const { dir, work, a, b } = repos();
    expect(g(work, "rev-parse", "origin/main")).toBe(a);
    const git = gitRunner(work, testEnv());
    expect(resolveBase(git)).toBe(b);
    expect(g(work, "merge-base", a, b)).toBe(a);
    expect(g(work, "rev-parse", "origin/main")).toBe(a); // no ref written
    expect(fs.existsSync(join(work, ".git", "FETCH_HEAD"))).toBe(false);
    expect(() => resolveBase(git, "no-such-branch")).toThrow(Refusal);
    const shallow = join(dir, "shallow");
    const url = `file://${join(dir, "origin.git").replace(/\\/g, "/")}`;
    g(dir, "clone", "--quiet", "--depth", "1", url, shallow);
    expect(() => resolveBase(gitRunner(shallow, testEnv()))).toThrow(/shallow/);
  });

  /** A script that records its PID in `dir`\pids and idles for 20 s, ignoring its arguments. */
  function stall(dir: string) {
    const script = join(dir, "stall.js");
    const pidFile = join(dir, "pids");
    fs.writeFileSync(
      script,
      `require("fs").appendFileSync(${JSON.stringify(pidFile)}, process.pid + "\\n");\nsetTimeout(() => {}, 20000);\n`,
    );
    const pids = () =>
      fs.existsSync(pidFile)
        ? fs.readFileSync(pidFile, "utf8").split("\n").filter(Boolean).map(Number)
        : [];
    return { script, pids };
  }

  it("a git call that does not finish fails at its deadline, allowFail or not (DER-96)", () => {
    const dir = tempDir();
    const hang = stall(dir);
    const git = gitRunner(dir, testEnv(), {
      deadlineMs: 1000,
      command: [process.execPath, hang.script],
    });
    const t0 = Date.now();
    try {
      expect(() => git(["ls-remote", "origin", "refs/heads/main"])).toThrow(
        "git ls-remote origin refs/heads/main did not finish within 1s",
      );
      expect(() => git(["cat-file", "-e", "x"], { allowFail: true })).toThrow(
        /did not finish within 1s/,
      );
    } finally {
      started.push(...hang.pids());
    }
    expect(Date.now() - t0).toBeLessThan(15_000);
  });

  it("resolveBase fails when ls-remote hangs, and the stalled transport is killed (DER-96)", async () => {
    const dir = tempDir();
    const hang = stall(dir);
    const work = join(dir, "work");
    g(dir, "init", "--quiet", "-b", "main", work);
    g(work, "remote", "add", "origin", "ssh://gate.invalid/x.git");
    const node = process.execPath.replace(/\\/g, "/");
    const env = withVars(testEnv(), {
      GIT_SSH_COMMAND: `"${node}" "${hang.script.replace(/\\/g, "/")}"`,
      GIT_SSH_VARIANT: "simple",
    });
    const t0 = Date.now();
    try {
      expect(() => resolveBase(gitRunner(work, env, { deadlineMs: 3000 }))).toThrow(
        "git ls-remote origin refs/heads/main refs/heads/main^{} did not finish within 3s",
      );
    } finally {
      started.push(...hang.pids());
    }
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(hang.pids().length).toBe(1);
    if (onWindows) {
      await new Promise((r) => setTimeout(r, 500));
      expect(hang.pids().filter(alive)).toEqual([]);
    }
  });

  it("git under the gate's env ignores replace refs (DER-96)", () => {
    const { work, a, b } = repos();
    g(work, "fetch", "--quiet", "origin");
    g(work, "replace", b, a);
    // Without the gate's env (also when this test runs inside the gate), git follows the replace ref.
    const plain = spawnSync("git", ["log", "-1", "--format=%s", b], {
      cwd: work,
      encoding: "utf8",
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: undefined },
    });
    expect(plain.stdout.trim()).toBe("A");
    expect(gitRunner(work, testEnv())(["log", "-1", "--format=%s", b])).toBe("B");
  });

  /**
   * A clone whose origin's main has this repo's drizzle/ and whose stale origin/main predates it,
   * and a PR commit on top of main made by `change` (run in the clone). The clone's package.json
   * runs this repo's check-migrations.mjs, so the step runs the gate's command, `pnpm check:migrations`.
   */
  function migrationRepo(change: (work: string) => void) {
    const dir = tempDir();
    const origin = join(dir, "origin.git");
    g(dir, "init", "--quiet", "--bare", "-b", "main", origin);
    const work = join(dir, "work");
    g(dir, "clone", "--quiet", origin, work);
    g(work, "commit", "--quiet", "--allow-empty", "-m", "A");
    g(work, "push", "--quiet", "origin", "HEAD:main");
    const a = g(work, "rev-parse", "HEAD");
    fs.cpSync(join(root, "drizzle"), join(work, "drizzle"), { recursive: true });
    const script = join(root, "scripts", "check-migrations.mjs").replace(/\\/g, "/");
    fs.writeFileSync(
      join(work, "package.json"),
      JSON.stringify({ private: true, scripts: { "check:migrations": `node "${script}"` } }),
    );
    g(work, "add", ".");
    g(work, "commit", "--quiet", "-m", "B");
    g(work, "push", "--quiet", "origin", "HEAD:main");
    g(work, "update-ref", "refs/remotes/origin/main", a); // stale: no drizzle/ there
    change(work);
    g(work, "add", "-A");
    g(work, "commit", "--quiet", "--allow-empty", "-m", "PR");
    return { dir, work };
  }

  async function gateMigrationStep(work: string, dir: string) {
    const env = testEnv();
    const git = gitRunner(work, env);
    const step = gatePlan().find((s: { id: string }) => s.id === "check:migrations")!;
    const vars = stepVars(step, { baseRef: resolveBase(git) });
    const logFile = join(dir, "check-migrations.log");
    const result = await runStep(new Processes({ env, watch: null }), step.command, {
      cwd: work,
      env: withVars(env, vars),
      logFile,
      timeoutMs: step.timeoutMs,
    });
    return { result, log: fs.readFileSync(logFile, "utf8"), base: vars.MIGRATIONS_BASE_REF };
  }

  it("runs check:migrations on the commit against origin's main, not a stale origin/main", async () => {
    const { dir, work } = migrationRepo((w) => fs.writeFileSync(join(w, "README.md"), "x\n"));
    const { result, log, base } = await gateMigrationStep(work, dir);
    expect(result.exitCode).toBe(0);
    expect(log).toContain(`HEAD against ${base}`);
    expect(log).toContain("New migrations: none");
    expect(log).toContain("PASS");
    expect(summarize([{ id: "check:migrations", ...result }]).exitCode).toBe(0);
  });

  it("fails the gate when check:migrations fails", async () => {
    const { dir, work } = migrationRepo((w) => {
      const first = fs.readdirSync(join(w, "drizzle")).find((f) => f.endsWith(".sql"))!;
      fs.appendFileSync(join(w, "drizzle", first), "\nDROP TABLE items;\n");
    });
    const { result, log } = await gateMigrationStep(work, dir);
    expect(result.exitCode).toBe(1);
    expect(log).toContain("FAIL");
    const summary = summarize([{ id: "check:migrations", ...result }]);
    expect(summary.exitCode).toBe(1);
    expect(summary.lines[0]).toMatch(/^FAIL {2}check:migrations .*exit 1/);
  });

  it("checks out with hooks off and verifies HEAD", () => {
    const { dir, work, a, b } = repos();
    g(work, "fetch", "--quiet", "origin");
    const hook = join(work, ".git", "hooks", "post-checkout");
    fs.writeFileSync(
      hook,
      '#!/bin/sh\necho ran > "$(git rev-parse --git-common-dir)/hook-ran"\ngit checkout -q --detach HEAD~1\n',
      { mode: 0o755 },
    );
    const paths = {
      wt: join(dir, "gate", "checkout"),
      marker: join(dir, "gate", "checkout.gate"),
      noHooks: join(dir, "gate", "no-hooks"),
    };
    fs.mkdirSync(join(dir, "gate"));
    const git = gitRunner(work, gateEnv(process.env, { tmpDir: dir, noHooks: paths.noHooks }));
    addCheckout(paths, b, git);
    expect(g(paths.wt, "rev-parse", "HEAD")).toBe(b);
    expect(fs.existsSync(join(work, ".git", "hook-ran"))).toBe(false);
    g(paths.wt, "-c", `core.hooksPath=${paths.noHooks}`, "checkout", "--quiet", "--detach", a);
    expect(() => checkHead(paths.wt, b, git)).toThrow(`not ${b}`);
  });

  /** A post-checkout hook that leaves a mark when git runs it. */
  const hookIn = (folder: string, mark: string) => {
    fs.mkdirSync(folder, { recursive: true });
    const script = `#!/bin/sh\necho ran > "${mark.replace(/\\/g, "/")}"\n`;
    fs.writeFileSync(join(folder, "post-checkout"), script, { mode: 0o755 });
  };

  it("refuses a no-hooks folder that has anything in it, and runs no git", () => {
    const { dir, b } = repos();
    const work = join(dir, "work");
    g(work, "fetch", "--quiet", "origin");
    const mark = join(dir, "hook-ran");
    const paths = {
      wt: join(dir, "gate", "checkout"),
      marker: join(dir, "gate", "checkout.gate"),
      noHooks: join(dir, "gate", "no-hooks"),
    };
    hookIn(paths.noHooks, mark);
    const git = gitRunner(work, gateEnv(process.env, { tmpDir: dir, noHooks: paths.noHooks }));
    expect(() => addCheckout(paths, b, git)).toThrow(Refusal);
    expect(() => git(["rev-parse", "HEAD"])).toThrow(Refusal);
    expect(fs.existsSync(paths.wt)).toBe(false);
    expect(fs.existsSync(mark)).toBe(false);
  });

  it.runIf(onWindows)("refuses a no-hooks junction, even to an empty folder", () => {
    const { dir, b } = repos();
    const work = join(dir, "work");
    g(work, "fetch", "--quiet", "origin");
    const mark = join(dir, "hook-ran");
    const elsewhere = join(dir, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.mkdirSync(join(dir, "gate"));
    const paths = {
      wt: join(dir, "gate", "checkout"),
      marker: join(dir, "gate", "checkout.gate"),
      noHooks: join(dir, "gate", "no-hooks"),
    };
    fs.symlinkSync(elsewhere, paths.noHooks, "junction");
    const git = gitRunner(work, gateEnv(process.env, { tmpDir: dir, noHooks: paths.noHooks }));
    expect(() => addCheckout(paths, b, git)).toThrow(Refusal);
    // Filled after the gate started: still refused before git runs.
    hookIn(elsewhere, mark);
    expect(() => git(["rev-parse", "HEAD"])).toThrow(Refusal);
    expect(fs.existsSync(paths.wt)).toBe(false);
    expect(fs.existsSync(mark)).toBe(false);
  });
});

describe("merge gate: environment (4, 11)", () => {
  const poisoned = {
    PATH: "C:\\bin;C:\\caller\\node_modules\\.bin;F:\\gate\\UnderWraps\\checkout\\node_modules\\.bin;C:/other/node_modules/.bin/",
    USERPROFILE: "C:\\Users\\x",
    SystemRoot: "C:\\Windows",
    DATABASE_URL: "postgres://prod",
    TEST_POSTGRES_URL: "postgres://shared",
    PGHOST: "db.example",
    NEXT_DIST_DIR: "C:\\other\\.next",
    E2E_REUSE_SERVER: "1",
    AUTH_SECRET: "real",
    GH_TOKEN: "ghp_x",
    GITHUB_TOKEN: "ghp_x",
    NODE_AUTH_TOKEN: "npm_x",
    NPM_TOKEN: "npm_x",
    NODE_DEBUG: "http",
    NODE_OPTIONS: "--require C:\\other\\hook.js",
    CLAUDE_CODE_MESSAGING_TOKEN: "x",
    CHIEF_WEBHOOK_KEY: "x",
    GIT_DIR: "C:\\other\\.git",
    GIT_CONFIG_COUNT: "1",
    npm_package_json: "C:\\other\\package.json",
    INIT_CWD: "C:\\other",
    CI: "false",
    TEMP: "C:\\Temp",
    Tmp: "C:\\Temp",
  };
  const tmpDir = "F:\\gate\\UnderWraps\\tmp";
  const checkout = "F:\\gate\\UnderWraps\\checkout";

  it("keeps only the allowlist, with PATH stripped of other checkouts' node_modules\\.bin", () => {
    expect(gateEnv(poisoned, { tmpDir, checkout })).toEqual({
      PATH: "C:\\bin;F:\\gate\\UnderWraps\\checkout\\node_modules\\.bin",
      USERPROFILE: "C:\\Users\\x",
      SystemRoot: "C:\\Windows",
      CI: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      FORCE_COLOR: "0",
      GIT_TERMINAL_PROMPT: "0",
      GIT_NO_REPLACE_OBJECTS: "1",
      TEMP: tmpDir,
      TMP: tmpDir,
      TMPDIR: tmpDir,
    });
  });

  it("turns git replace refs off in every child's env (DER-96)", () => {
    const dir = tempDir();
    const env = withVars(gateEnv(process.env, { tmpDir: dir }), { EXTRA: "1" });
    const r = gateSpawnSync(
      process.execPath,
      ["-e", "process.stdout.write(process.env.GIT_NO_REPLACE_OBJECTS ?? 'unset')"],
      { env, encoding: "utf8" },
    );
    expect(r.stdout).toBe("1");
  });

  it("reads PATH entries as cmd.exe does before dropping other node_modules\\.bin", () => {
    const entries = [
      "C:\\bin",
      '"C:\\caller\\node_modules\\.bin"',
      "C:\\caller\\NODE_MODULES\\.BIN\\\\",
      "c:/caller/node_modules/.bin/",
      "C:\\caller\\node_modules\\.bin.",
      "C:\\caller\\node_modules\\.bin. ",
      " C:\\caller\\node_modules\\.bin ",
      "\\\\?\\C:\\caller\\node_modules\\.bin",
      "C:\\caller\\x\\..\\node_modules\\.\\.bin",
      '"C:\\a;b\\node_modules\\.bin"',
      '"F:\\gate\\UnderWraps\\checkout\\node_modules\\.bin\\"',
    ];
    expect(cleanPath(entries.join(";"), checkout).split(";")).toEqual([
      "C:\\bin",
      '"F:\\gate\\UnderWraps\\checkout\\node_modules\\.bin\\"',
    ]);
  });

  it.runIf(onWindows)("drops a node_modules\\.bin reached by a short name or a junction", () => {
    const dir = tempDir();
    const bin = join(dir, "long folder name", "node_modules", ".bin");
    fs.mkdirSync(bin, { recursive: true });
    const alias = join(dir, "alias");
    fs.symlinkSync(bin, alias, "junction");
    const short = spawnSync("cmd", ["/d", "/s", "/c", `"for %I in ("${bin}") do @echo %~sI"`], {
      encoding: "utf8",
      windowsVerbatimArguments: true,
    }).stdout.trim();
    expect(fs.existsSync(short)).toBe(true);
    expect(cleanPath(["C:\\bin", short, alias].join(";"), checkout)).toBe("C:\\bin");
  });

  it("keeps the parent's NODE_V8_COVERAGE out of every child", () => {
    const dir = tempDir();
    const saved = process.env.NODE_V8_COVERAGE;
    process.env.NODE_V8_COVERAGE = join(dir, "coverage");
    try {
      const env = gateEnv(process.env, { tmpDir: dir });
      const r = gateSpawnSync(
        process.execPath,
        ["-e", "process.stdout.write(JSON.stringify(Object.keys(process.env)))"],
        { env, encoding: "utf8" },
      );
      const keys = JSON.parse(String(r.stdout)).map((k: string) => k.toUpperCase());
      expect(keys).not.toContain("NODE_V8_COVERAGE");
    } finally {
      if (saved === undefined) delete process.env.NODE_V8_COVERAGE;
      else process.env.NODE_V8_COVERAGE = saved;
    }
  });

  it("turns git hooks off for every git the gate or a step runs", () => {
    const env = gateEnv({}, { tmpDir, noHooks: "F:\\gate\\UnderWraps\\no-hooks" });
    expect(env).toMatchObject({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.hooksPath",
      GIT_CONFIG_VALUE_0: "F:\\gate\\UnderWraps\\no-hooks",
    });
  });

  it("keeps the shared browser and npm caches only on F:", () => {
    const kept = gateEnv(
      {
        PLAYWRIGHT_BROWSERS_PATH: "F:\\caches\\ms-playwright",
        npm_config_cache: "F:\\caches\\npm",
      },
      { tmpDir },
    );
    expect(kept.PLAYWRIGHT_BROWSERS_PATH).toBe("F:\\caches\\ms-playwright");
    expect(kept.npm_config_cache).toBe("F:\\caches\\npm");
    const offF = gateEnv(
      { PLAYWRIGHT_BROWSERS_PATH: "C:\\ms-playwright", npm_config_cache: "D:\\npm" },
      { tmpDir },
    );
    expect(offF).not.toHaveProperty("PLAYWRIGHT_BROWSERS_PATH");
    expect(offF).not.toHaveProperty("npm_config_cache");
    const fromMachine = gateEnv({}, { tmpDir, machine: { PLAYWRIGHT_BROWSERS_PATH: "F:\\pw" } });
    expect(fromMachine.PLAYWRIGHT_BROWSERS_PATH).toBe("F:\\pw");
  });
});

describe("merge gate: work root (5)", () => {
  it("takes a folder under F:\\gate", () => {
    expect(checkWorkRoot("F:\\gate\\UnderWraps")).toBe("F:\\gate\\UnderWraps");
    expect(checkWorkRoot("f:/gate/UnderWraps/")).toBe("f:\\gate\\UnderWraps");
  });

  it.each([
    "C:\\gate\\UnderWraps",
    "D:\\gate\\UnderWraps",
    "F:\\elsewhere",
    "F:\\gate",
    "F:\\gate\\..\\elsewhere",
    "F:\\gate\\UnderWraps\\..\\..\\x",
    "F:\\gatekeeper\\x",
    "gate\\UnderWraps",
    "/gate/UnderWraps",
    "\\\\server\\share\\gate",
    "\\\\?\\F:\\gate\\x",
    "F:gate\\x",
    "F:\\",
    "",
  ])("refuses %j", (dir) => {
    expect(() => checkWorkRoot(dir)).toThrow(/F:\\gate/);
  });

  it.runIf(onWindows)("validates before creating and returns the real path", () => {
    const base = join(tempDir(), "gate");
    fs.mkdirSync(base);
    const outside = join(base, "..", "outside");
    expect(() => prepareWorkRoot(outside, base)).toThrow(Refusal);
    expect(fs.existsSync(outside)).toBe(false);
    expect(prepareWorkRoot(join(base, "a", "b"), base)).toBe(
      fs.realpathSync.native(join(base, "a", "b")),
    );
  });

  it.runIf(onWindows)("refuses a work root that is or passes through a junction", () => {
    const dir = tempDir();
    const base = join(dir, "gate");
    const target = join(dir, "target");
    fs.mkdirSync(base);
    fs.mkdirSync(target);
    fs.symlinkSync(target, join(base, "link"), "junction");
    expect(() => prepareWorkRoot(join(base, "link"), base)).toThrow(/junction/);
    expect(() => prepareWorkRoot(join(base, "link", "inner"), base)).toThrow(/junction/);
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it("the no-writes preload stops a write or a child process before it happens (DER-96)", () => {
    const dir = tempDir();
    const target = join(dir, "made");
    const preload = noWrites();
    for (const code of [
      `import { mkdirSync } from "node:fs"; mkdirSync(${JSON.stringify(target)});`,
      `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(target)}, "x");`,
      `import { writeFile } from "node:fs/promises"; await writeFile(${JSON.stringify(target)}, "x");`,
      `import fs from "node:fs"; fs.closeSync(fs.openSync(${JSON.stringify(target)}, "w"));`,
      `import { spawnSync } from "node:child_process"; spawnSync("cmd", ["/c", "mkdir", ${JSON.stringify(target)}]);`,
    ]) {
      const r = spawnSync(process.execPath, [...preload, "--input-type=module", "-e", code], {
        encoding: "utf8",
      });
      expect(r.status, `${code}\n${r.stderr}`).toBe(BLOCKED);
      expect(fs.existsSync(target)).toBe(false);
    }
    const reads = spawnSync(
      process.execPath,
      [...preload, "--input-type=module", "-e", `import fs from "node:fs"; fs.readdirSync(".");`],
      { encoding: "utf8" },
    );
    expect(reads.status, reads.stderr).toBe(0);
  });

  it("the script exits 2 before touching anything when the work root is off F:\\gate", () => {
    const script = join(root, "scripts/merge-gate.mjs");
    const preload = noWrites();
    for (const dir of ["D:\\gate\\UnderWraps", "C:\\gate\\UnderWraps", "F:\\gate\\..\\x"]) {
      const r = spawnSync(process.execPath, [...preload, script, "HEAD", "--work-root", dir], {
        encoding: "utf8",
      });
      expect(r.stderr).not.toContain("NO-WRITES");
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("work root must be a folder under F:\\gate");
    }
  });

  it("takes F:\\gate\\UnderWraps itself or a folder inside it, by path segment (DER-96)", () => {
    expect(checkWorkRoot("F:\\gate\\UnderWraps\\inner")).toBe("F:\\gate\\UnderWraps\\inner");
    expect(checkWorkRoot("f:\\GATE\\underwraps\\a\\b")).toBe("f:\\GATE\\underwraps\\a\\b");
    expect(checkWorkRoot("F:\\gate\\UnderWraps\\x\\..")).toBe("F:\\gate\\UnderWraps");
  });

  it.each([
    "F:\\gate\\UnderWraps-old",
    "F:\\gate\\UnderWraps-old\\pg",
    "f:\\GATE\\UNDERWRAPS-OLD",
    "F:\\gate\\UnderWrapsX",
    "F:\\gate\\Other",
    "F:\\gate\\UnderWraps\\..\\UnderWraps-old",
    "F:\\gate\\UnderWraps\\..",
    "F:\\gate\\UnderWraps\\a\\..\\..\\..\\x",
  ])("refuses %j, outside F:\\gate\\UnderWraps (DER-96)", (dir) => {
    expect(() => checkWorkRoot(dir)).toThrow(Refusal);
  });

  it.runIf(onWindows)(
    "prepareWorkRoot refuses a sibling sharing the root's prefix and creates nothing (DER-96)",
    () => {
      const base = join(tempDir(), "UnderWraps");
      fs.mkdirSync(base);
      for (const outside of [`${base}-old`, `${base}X`, join(base, "..", "elsewhere")]) {
        expect(() => prepareWorkRoot(outside, base)).toThrow(Refusal);
        expect(fs.existsSync(outside)).toBe(false);
      }
      fs.mkdirSync(`${base}-old`);
      expect(() => prepareWorkRoot(`${base}-old`, base)).toThrow(Refusal);
      expect(prepareWorkRoot(base, base)).toBe(fs.realpathSync.native(base));
      expect(prepareWorkRoot(join(base, "child"), base)).toBe(
        fs.realpathSync.native(join(base, "child")),
      );
    },
  );

  it("the script exits 2 for a sibling of F:\\gate\\UnderWraps, writing nothing (DER-96)", () => {
    const script = join(root, "scripts/merge-gate.mjs");
    const preload = noWrites();
    for (const dir of ["F:\\gate\\UnderWraps-old", "F:\\gate\\Other"]) {
      const r = spawnSync(process.execPath, [...preload, script, "--clean", "--work-root", dir], {
        encoding: "utf8",
      });
      expect(r.stderr).not.toContain("NO-WRITES");
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("F:\\gate\\UnderWraps");
    }
  });
});

describe("merge gate: owned folders (5)", () => {
  /** A real work root, and a target outside it holding a "live" cluster's files. */
  function rootAndTarget() {
    const dir = tempDir();
    const root = join(dir, "root");
    const target = join(dir, "target");
    fs.mkdirSync(root);
    fs.mkdirSync(join(target, "data"), { recursive: true });
    fs.writeFileSync(join(target, "data", "postmaster.pid"), "1\n");
    return { root, target };
  }

  it("takes real or missing owned folders", () => {
    const { root } = rootAndTarget();
    expect(() => checkOwned(root, OWNED)).not.toThrow();
    for (const child of OWNED) fs.mkdirSync(join(root, child), { recursive: true });
    expect(() => checkOwned(root, OWNED)).not.toThrow();
  });

  it.each(["checkout", "pg", "tmp", "logs", "no-hooks"])("refuses a junction at %s", (child) => {
    const { root, target } = rootAndTarget();
    fs.symlinkSync(target, join(root, child), "junction");
    expect(() => checkOwned(root, OWNED)).toThrow(Refusal);
  });

  it("refuses a junction below an owned folder, and a file in its place", () => {
    const { root, target } = rootAndTarget();
    fs.mkdirSync(join(root, "pg"));
    fs.symlinkSync(join(target, "data"), join(root, "pg", "data"), "junction");
    expect(() => checkOwned(root, OWNED)).toThrow(Refusal);
    fs.writeFileSync(join(root, "tmp"), "");
    expect(() => checkOwned(root, ["tmp"])).toThrow(Refusal);
  });

  it("the throwaway cluster neither stops nor removes anything through a junction", async () => {
    const { root, target } = rootAndTarget();
    fs.symlinkSync(target, join(root, "pg"), "junction");
    const calls: string[] = [];
    const pg = new ThrowawayPostgres({
      dir: join(root, "pg"),
      logFile: join(root, "pg.log"),
      initdb: async () => 0,
      pgCtl: async (args: string[]) => {
        calls.push(args.join(" "));
        return 0;
      },
      guard: () => checkOwned(root, OWNED),
    });
    await expect(Promise.resolve().then(() => pg.reset())).rejects.toThrow(Refusal);
    expect(calls).toEqual([]);
    expect(fs.existsSync(join(target, "data", "postmaster.pid"))).toBe(true);
  });
});

describe("merge gate: worktree removal (6)", { timeout: 60_000 }, () => {
  const g = (cwd: string, ...args: string[]) => {
    const r = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
      { cwd, encoding: "utf8" },
    );
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  function setupRepo() {
    const dir = tempDir();
    const repo = join(dir, "repo");
    g(dir, "init", "--quiet", "-b", "main", repo);
    fs.writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
    fs.writeFileSync(join(repo, "a.txt"), "a\n");
    g(repo, "add", ".");
    g(repo, "commit", "--quiet", "-m", "A");
    const sha = g(repo, "rev-parse", "HEAD");
    fs.mkdirSync(join(dir, "gate"));
    const paths = {
      wt: join(dir, "gate", "checkout"),
      marker: join(dir, "gate", "checkout.gate"),
      noHooks: join(dir, "gate", "no-hooks"),
    };
    const git = gitRunner(repo, testEnv());
    return { dir, repo, sha, paths, git };
  }
  const listed = (repo: string) => g(repo, "worktree", "list", "--porcelain");

  it("removes a clean gate worktree, ignored output included, without pruning others", () => {
    const { dir, repo, sha, paths, git } = setupRepo();
    const stray = join(dir, "stray");
    g(repo, "worktree", "add", "--quiet", "--detach", stray, sha);
    fs.rmSync(stray, { recursive: true, force: true }); // prunable, not the gate's to prune
    addCheckout(paths, sha, git);
    fs.mkdirSync(join(paths.wt, "node_modules", "x"), { recursive: true });
    removeCheckout(paths, git);
    expect(fs.existsSync(paths.wt)).toBe(false);
    expect(listed(repo)).toContain("stray");
  });

  it("refuses a dirty worktree and leaves it", () => {
    const { sha, paths, git } = setupRepo();
    addCheckout(paths, sha, git);
    fs.writeFileSync(join(paths.wt, "a.txt"), "changed\n");
    expect(() => removeCheckout(paths, git)).toThrow(/changes/);
    expect(fs.readFileSync(join(paths.wt, "a.txt"), "utf8")).toBe("changed\n");
  });

  it("refuses a folder the gate did not create", () => {
    const { repo, sha, paths, git } = setupRepo();
    g(repo, "worktree", "add", "--quiet", "--detach", paths.wt, sha);
    expect(() => removeCheckout(paths, git)).toThrow(/not created by the gate/);
    expect(fs.existsSync(join(paths.wt, "a.txt"))).toBe(true);
  });

  it.runIf(onWindows).each([
    ["at the top of the checkout", ["lnk"]],
    ["inside a real folder of the checkout", ["real", "lnk"]],
  ])("deletes nothing through a junction %s; the outside files survive (DER-96)", (_name, link) => {
    const { dir, sha, paths, git } = setupRepo();
    const outside = join(dir, "outside");
    fs.mkdirSync(join(outside, "node_modules"), { recursive: true });
    fs.writeFileSync(join(outside, "node_modules", "keep.txt"), "keep\n");
    addCheckout(paths, sha, git);
    fs.mkdirSync(join(paths.wt, "node_modules", "x"), { recursive: true });
    if (link.length > 1) fs.mkdirSync(join(paths.wt, ...link.slice(0, -1)));
    const junction = join(paths.wt, ...link);
    fs.symlinkSync(outside, junction, "junction");
    expect(() => removeCheckout(paths, git)).toThrow(Refusal);
    expect(() => removeCheckout(paths, git)).toThrow(/junction or link/);
    expect(fs.readFileSync(join(outside, "node_modules", "keep.txt"), "utf8")).toBe("keep\n");
    expect(fs.existsSync(join(paths.wt, "a.txt"))).toBe(true);
    expect(fs.existsSync(join(paths.wt, "node_modules", "x"))).toBe(true);
    fs.rmdirSync(junction);
  });

  it.runIf(onWindows)(
    "removes a junction inside ignored output as the link itself; the outside files survive (DER-96)",
    () => {
      const { dir, sha, paths, git } = setupRepo();
      const outside = join(dir, "outside");
      fs.mkdirSync(outside);
      fs.writeFileSync(join(outside, "keep.txt"), "keep\n");
      addCheckout(paths, sha, git);
      const modules = join(paths.wt, "node_modules");
      fs.mkdirSync(join(modules, "x"), { recursive: true });
      fs.writeFileSync(join(modules, "x", "f.txt"), "f\n");
      fs.symlinkSync(outside, join(modules, "linked"), "junction");
      const entry = fs
        .readdirSync(modules, { withFileTypes: true })
        .find((e) => e.name === "linked");
      expect(entry?.isSymbolicLink()).toBe(true);
      removeCheckout(paths, git);
      expect(fs.existsSync(paths.wt)).toBe(false);
      expect(fs.readFileSync(join(outside, "keep.txt"), "utf8")).toBe("keep\n");
    },
  );

  it.runIf(onWindows)(
    "refuses when a junction inside ignored output cannot be removed; nothing through it is deleted (DER-96)",
    () => {
      const { dir, sha, paths, git } = setupRepo();
      const outside = join(dir, "outside");
      fs.mkdirSync(outside);
      fs.writeFileSync(join(outside, "keep.txt"), "keep\n");
      addCheckout(paths, sha, git);
      const junction = join(paths.wt, "node_modules", "linked");
      fs.mkdirSync(join(paths.wt, "node_modules"));
      fs.symlinkSync(outside, junction, "junction");
      const failing = {
        ...fs,
        rmdirSync: (p: fs.PathLike) => {
          if (String(p) === junction) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
          return fs.rmdirSync(p);
        },
      };
      expect(() => removeCheckout(paths, git, failing)).toThrow(Refusal);
      expect(() => removeCheckout(paths, git, failing)).toThrow(junction);
      expect(fs.readFileSync(join(outside, "keep.txt"), "utf8")).toBe("keep\n");
      expect(fs.lstatSync(junction).isSymbolicLink()).toBe(true);
      expect(fs.existsSync(join(paths.wt, "a.txt"))).toBe(true);
      fs.rmdirSync(junction);
    },
  );
});

describe.runIf(onWindows)("merge gate: lock (7)", () => {
  it("lets one holder in at a time and frees the lock when it is released", async () => {
    const name = lockName(`F:\\gate\\test-${process.pid}-${Date.now()}`);
    const release = await acquireLock(name);
    await expect(acquireLock(name)).rejects.toThrow(Refusal);
    await release();
    const again = await acquireLock(name);
    await again();
  });

  it("leaves no stale lock when the holder dies", async () => {
    const name = lockName(`F:\\gate\\test-dead-${process.pid}-${Date.now()}`);
    const holder = spawn(
      process.execPath,
      [
        "-e",
        `require("net").createServer().listen(${JSON.stringify(name)}, () => console.log("held"))`,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    started.push(holder.pid!);
    await new Promise((r) => holder.stdout!.once("data", r));
    await expect(acquireLock(name)).rejects.toThrow(Refusal);
    holder.kill();
    await new Promise((r) => holder.once("exit", r));
    const release = await acquireLock(name);
    await release();
  });

  it.runIf(fs.existsSync("F:\\gate\\UnderWraps"))(
    "a second gate exits 2 and kills nothing while the lock is held",
    async () => {
      let release: (() => Promise<void>) | null = null;
      try {
        release = await acquireLock(lockName(fs.realpathSync.native("F:\\gate\\UnderWraps")));
      } catch (e) {
        if (!(e instanceof Refusal)) throw e; // a gate is running: it holds the lock for us
      }
      const bystander = idler(60_000, "F:\\gate\\UnderWraps\\checkout");
      try {
        const r = spawnSync(process.execPath, [join(root, "scripts/merge-gate.mjs"), "HEAD"], {
          encoding: "utf8",
        });
        expect(r.status).toBe(2);
        expect(r.stderr).toContain("another gate");
        expect(alive(bystander.pid!)).toBe(true);
      } finally {
        await release?.();
      }
    },
  );
});

describe("merge gate: processes (8, 11, 12)", { timeout: 60_000 }, () => {
  it("kills only the processes it started", async () => {
    const bystander = idler(30_000, "F:\\gate\\UnderWraps\\checkout-backup");
    const procs = new Processes({ env: testEnv() });
    const own = procs.spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    started.push(own.pid!);
    expect(await procs.killAll(20_000)).toEqual([]);
    expect(own.exitCode !== null || own.signalCode !== null).toBe(true);
    expect(alive(bystander.pid!)).toBe(true);
  });

  it("reports a process it could not kill", async () => {
    const procs = new Processes({ env: testEnv(), kill: async () => false, watch: null });
    const own = procs.spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    started.push(own.pid!);
    expect(await procs.killAll(200)).toEqual([own.pid]);
  });

  it("a step whose timeout kill fails returns instead of hanging", async () => {
    const dir = tempDir();
    const procs = new Processes({ env: testEnv(), kill: async () => false, watch: null });
    const t0 = Date.now();
    const result = await runStep(procs, `"${process.execPath}" -e "setTimeout(() => {}, 5000)"`, {
      cwd: dir,
      env: testEnv(),
      logFile: join(dir, "step.log"),
      timeoutMs: 200,
      graceMs: 300,
    });
    for (const pid of procs.pids()) started.push(pid);
    expect(result.exitCode).toBe(124);
    expect(result.killFailed).toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it("tracks descendants by parent PID and creation time, never a recycled PID", () => {
    const tree = new ProcessTree();
    const root = tree.addRoot(100, 1000);
    const row = (pid: number, ppid: number, created: number) => ({ pid, ppid, created });
    tree.update({
      at: 1500,
      rows: [
        row(100, 1, 1001),
        row(200, 100, 1100), // child
        row(300, 200, 1200), // grandchild
        row(400, 100, 900), // older than the root: its parent was an earlier PID 100
        row(500, 7, 1300), // unrelated
      ],
    });
    expect(root.created).toBe(1001);
    tree.gone(root, 1600);
    // The root and the child are gone; PID 100 and 200 are reused by unrelated processes.
    tree.update({
      at: 2500,
      rows: [
        row(100, 7, 2000),
        row(200, 7, 2100),
        row(300, 200, 1200), // the orphaned grandchild, still ours
        row(600, 100, 2200), // a child of the new PID 100
        row(700, 200, 2300), // a child of the new PID 200
        row(800, 300, 2400), // a child of the grandchild
      ],
    });
    expect(
      tree
        .live()
        .map((e: { pid: number }) => e.pid)
        .sort(),
    ).toEqual([300, 800]);
  });

  it.runIf(onWindows)("kills a detached descendant that outlives its step root", async () => {
    const dir = tempDir();
    const pidFile = join(dir, "grandchild.pid");
    const script = [
      'const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"],',
      '  { detached: true, stdio: "ignore" });',
      `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));`,
      "c.unref();",
      "setTimeout(() => {}, 500);",
    ].join("\n");
    const procs = new Processes({ env: testEnv() });
    const root = procs.spawn(process.execPath, ["-e", script], { stdio: "ignore" });
    await new Promise((r) => root.once("exit", r));
    const grandchild = Number(fs.readFileSync(pidFile, "utf8"));
    started.push(grandchild);
    expect(alive(grandchild)).toBe(true);
    expect(await procs.killAll(20_000)).toEqual([]);
    expect(alive(grandchild)).toBe(false);
    expect(procs.trackingError).toBeNull();
  });

  it("reads who listens on a port from netstat", () => {
    const text = [
      "  Proto  Local Address          Foreign Address        State           PID",
      "  TCP    0.0.0.0:3100           0.0.0.0:0              LISTENING       1234",
      "  TCP    127.0.0.1:3101         127.0.0.1:50000        ESTABLISHED     99",
      "  TCP    [::]:3102              [::]:0                 LISTENING       5678",
      "  TCP    [::1]:31020            [::]:0                 LISTENING       42",
      "  UDP    0.0.0.0:3100           *:*                                    77",
    ].join("\r\n");
    expect(parseListeners(text, [3100, 3101, 3102])).toEqual([
      { port: 3100, pid: 1234 },
      { port: 3102, pid: 5678 },
    ]);
  });

  it.runIf(onWindows)("reports a port's holder after teardown without killing it", async () => {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as net.AddressInfo;
    try {
      expect(await portHolders([port], testEnv())).toEqual([{ port, pid: process.pid }]);
    } finally {
      await new Promise((r) => server.close(r));
    }
    expect(await portHolders([port], testEnv())).toEqual([]);
  });

  it("starts every process through one helper that requires the cleaned env", () => {
    const sources = ["scripts/merge-gate.mjs", "scripts/merge-gate-lib.mjs"].map(read);
    // Any use of a child_process function, called or passed along: outside strings, not a method
    // such as re.exec, not a class method's own definition (Processes.spawn calls gateSpawn).
    const uses = (src: string) =>
      src
        .split("\n")
        .filter(
          (line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line) && !/^\s+\w+\([^)]*\)\s*\{$/.test(line),
        )
        .map((line) => line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""').trim())
        .filter((line) =>
          /(?<![.\w])(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\b/.test(line),
        );
    expect(uses(sources[0])).toEqual([]);
    expect(sources[0]).not.toMatch(/child_process/);
    // The import, and one call each inside gateSpawn and gateSpawnSync.
    expect(uses(sources[1])).toEqual([
      'import { spawn, spawnSync } from "";',
      "return spawn(command, args, { windowsHide: true, ...opts });",
      "return spawnSync(command, args, { windowsHide: true, ...opts });",
    ]);
    expect(() => gateSpawn(process.execPath, ["-v"], { env: process.env })).toThrow(/cleaned env/);
    expect(() => gateSpawnSync(process.execPath, ["-v"], {})).toThrow(/cleaned env/);
    expect(() => new Processes({ env: { ...testEnv() } })).toThrow(/cleaned env/);
    expect(
      gateSpawnSync(process.execPath, ["-v"], { env: withVars(testEnv(), { X: "1" }) }).status,
    ).toBe(0);
  });

  it("runs taskkill with the cleaned env", async () => {
    const dir = tempDir();
    const out = join(dir, "env.json");
    const env = gateEnv(process.env, { tmpDir: dir });
    const record = `require("fs").writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.env))`;
    const procs = new Processes({
      env,
      watch: null,
      killCommand: () => [process.execPath, ["-e", record]],
    });
    const own = procs.spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    started.push(own.pid!);
    expect(await procs.kill(own)).toBe(true);
    const seen = JSON.parse(fs.readFileSync(out, "utf8"));
    expect(seen.TEMP).toBe(dir);
    expect(seen.CI).toBe("1");
  });

  it("a stalled taskkill gives up at its own deadline", async () => {
    const procs = new Processes({
      env: testEnv(),
      watch: null,
      killCommand: () => [process.execPath, ["-e", "setTimeout(() => {}, 60000)"]],
      killDeadlineMs: 300,
    });
    const own = procs.spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    started.push(own.pid!);
    const t0 = Date.now();
    expect(await procs.kill(own)).toBe(false);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("the gate process exits non-zero within the grace period when a kill fails", () => {
    const dir = tempDir();
    const lib = pathToFileURL(join(root, "scripts/merge-gate-lib.mjs")).href;
    const script = join(dir, "stuck.mjs");
    const idle = join(dir, "idle.js");
    const idlePid = join(dir, "idle.pid");
    fs.writeFileSync(
      idle,
      `require("fs").writeFileSync(${JSON.stringify(idlePid)}, String(process.pid));\nsetTimeout(() => {}, 60000);\n`,
    );
    fs.writeFileSync(
      script,
      [
        `import { Processes, gateEnv, runStep } from ${JSON.stringify(lib)};`,
        `const env = gateEnv(process.env, { tmpDir: ${JSON.stringify(dir)} });`,
        "const procs = new Processes({ env, kill: async () => false, watch: null });",
        `const r = await runStep(procs, ${JSON.stringify(`"${process.execPath}" "${idle}"`)}, {`,
        `  cwd: ${JSON.stringify(dir)}, env, logFile: ${JSON.stringify(join(dir, "step.log"))},`,
        "  timeoutMs: 500, graceMs: 1000 });",
        "console.log(JSON.stringify({ pids: procs.pids(), killFailed: r.killFailed }));",
        "const left = await procs.killAll(1000);",
        "process.exitCode = left.length ? 1 : 0;",
      ].join("\n"),
    );
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", timeout: 20_000 });
    const out = r.stdout.trim() ? JSON.parse(r.stdout.trim().split("\n")[0]) : { pids: [] };
    for (const pid of out.pids) started.push(pid);
    if (fs.existsSync(idlePid)) started.push(Number(fs.readFileSync(idlePid, "utf8")));
    expect(r.status).toBe(1);
    expect(out.killFailed).toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(10_000);
  });
});

describe("merge gate: throwaway Postgres (9, 10)", () => {
  /** When the fake cluster started, in seconds (postmaster.pid's third line). */
  const STARTED = 1_765_000_000;
  const POSTGRES_EXE = "C:\\Program Files\\PostgreSQL\\15\\bin\\postgres.exe";
  /** A process, none ("not running"), or "fail": the lookup itself failed. */
  type Info = { exe: string; created: number } | null | "fail";

  /**
   * A fake pg_ctl: answers from `codes` by subcommand (null: it could not start; "timeout": it did
   * not finish by its deadline) and records calls. The process table has PID 123 as the gate's own
   * postgres.exe, started at STARTED.
   */
  function fakePg(
    codes: Record<string, number | null | "timeout">,
    { port = 54329, initdb = undefined as ((data: string) => void) | undefined } = {},
  ) {
    const calls: string[] = [];
    const dir = join(tempDir(), "pg");
    const data = join(dir, "data");
    let info: Info = { exe: POSTGRES_EXE, created: STARTED * 1000 + 300 };
    const pg = new ThrowawayPostgres({
      dir,
      logFile: join(dir, "..", "pg.log"),
      initdb: async () => {
        initdb?.(data);
        return 0;
      },
      pgCtl: async (args: string[]) => {
        const sub = args.find((a) => ["start", "stop", "status"].includes(a))!;
        calls.push(sub);
        return sub in codes ? codes[sub] : 0;
      },
      freePort: async () => port,
      postgresExe: POSTGRES_EXE,
      processInfo: async (pid: number) => {
        if (info === "fail") throw new Error("could not look up pid 123: PowerShell exited 1");
        return pid === 123 ? info : null;
      },
    });
    /** A postmaster.pid as Postgres writes it: PID, data folder, start time, port, and the rest. */
    const running = ({ dataDir = data.replace(/\\/g, "/"), stamp = STARTED } = {}) => {
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(
        join(data, "postmaster.pid"),
        `123\n${dataDir}\n${stamp}\n${port}\n\n${PG_HOST}\n  1234  5678\nready   \n`,
      );
    };
    const setProcess = (next: Info) => (info = next);
    return { pg, calls, dir, data, running, setProcess };
  }
  /** A port on PG_HOST that nothing listens on. */
  async function closedPort() {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, PG_HOST, () => r()));
    const { port } = server.address() as net.AddressInfo;
    await new Promise((r) => server.close(r));
    return port;
  }
  /** Runs `fn` with a port on PG_HOST that accepts connections. */
  async function withOpenPort(fn: (port: number) => Promise<void>) {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, PG_HOST, () => r()));
    try {
      await fn((server.address() as net.AddressInfo).port);
    } finally {
      await new Promise((r) => server.close(r));
    }
  }
  const rejects = (p: () => Promise<unknown>) => Promise.resolve().then(p);

  it("binds and connects on 127.0.0.1 only", () => {
    expect(PG_HOST).toBe("127.0.0.1");
    expect(new URL(pgUrl(5433)).hostname).toBe(PG_HOST);
    expect(pgStartArgs("F:\\d", 5433, "F:\\l")).toContain(`-p 5433 -c listen_addresses=${PG_HOST}`);
  });

  it("stops the cluster even when the start failed or timed out", async () => {
    const { pg, calls, running } = fakePg({ start: 1, status: 3 });
    await expect(pg.start()).rejects.toThrow(/pg_ctl start/);
    running(); // the postmaster the failed start left behind
    expect(await pg.stop()).toBeNull();
    expect(calls).toContain("stop");
  });

  it("reports a stop that left the cluster running", async () => {
    const { pg, running } = fakePg({ stop: 1, status: 0 });
    expect(await pg.start()).toBe(pgUrl(54329));
    running();
    expect(await pg.stop()).toMatch(/still be running/);
  });

  it.each([
    ["pg_ctl cannot start at all", { stop: null, status: null }],
    ["status says no data folder", { stop: 0, status: 4 }],
    ["status exits with something else", { stop: 0, status: 1 }],
  ])("a stop is a failure without proof the cluster is down: %s", async (_name, codes) => {
    const { pg, running } = fakePg(codes);
    await pg.start();
    running();
    expect(await pg.stop()).toMatch(/still be running/);
  });

  it("takes pg_ctl status 3 as proof the cluster is down", async () => {
    const { pg, running } = fakePg({ status: 3 });
    await pg.start();
    running();
    expect(await pg.stop()).toBeNull();
  });

  it("takes no postmaster.pid and a closed port as proof, an open port as not", async () => {
    const closed = fakePg({ stop: null, status: null }, { port: await closedPort() });
    await closed.pg.start();
    expect(await closed.pg.stop()).toBeNull();

    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, PG_HOST, () => r()));
    try {
      const port = (server.address() as net.AddressInfo).port;
      const open = fakePg({ stop: null, status: null }, { port });
      await open.pg.start();
      expect(await open.pg.stop()).toMatch(/still be running/);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("stops a live cluster an earlier gate left in its folder before removing it", async () => {
    const { pg, calls, dir, running } = fakePg({ status: 0, stop: 1 });
    running();
    await expect(Promise.resolve().then(() => pg.reset())).rejects.toThrow(/still be running/);
    expect(fs.existsSync(join(dir, "data", "postmaster.pid"))).toBe(true);
    expect(calls).toEqual(["stop", "status"]);
  });

  it("stops a cluster whose PID, postgres.exe, start time and data folder all match", async () => {
    const { pg, calls, running } = fakePg({ status: 3 });
    await pg.start();
    running();
    calls.length = 0;
    expect(await pg.stop()).toBeNull();
    expect(calls).toEqual(["stop", "status"]);
  });

  it.each([
    ["the PID is not running", null, {}],
    ["the PID is another program", { exe: "C:\\Windows\\System32\\notepad.exe" }, {}],
    ["the PID started at another time", { created: (STARTED + 90) * 1000 }, {}],
    ["the file names another data folder", {}, { dataDir: "C:/Program Files/PostgreSQL/15/data" }],
  ])(
    "a postmaster.pid that does not prove the cluster is stale: %s; nothing is signalled",
    async (_name, proc, file) => {
      const { pg, calls, data, running, setProcess } = fakePg(
        { status: 0, stop: 0 },
        { port: await closedPort() },
      );
      await pg.start();
      running(file);
      fs.writeFileSync(join(data, "PG_VERSION"), "15\n");
      if (proc === null) setProcess(null);
      else setProcess({ exe: POSTGRES_EXE, created: STARTED * 1000 + 300, ...proc });
      calls.length = 0;
      expect(await pg.stop()).toBeNull();
      expect(calls).toEqual([]); // no pg_ctl stop, and no pg_ctl status that would signal that PID
      expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(false);
      expect(fs.existsSync(join(data, "PG_VERSION"))).toBe(true);
    },
  );

  it("a stale postmaster.pid is not proof the cluster is down while its port is open", async () => {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, PG_HOST, () => r()));
    try {
      const port = (server.address() as net.AddressInfo).port;
      const { pg, calls, running, setProcess } = fakePg({ status: 3 }, { port });
      await pg.start();
      running();
      setProcess(null);
      calls.length = 0;
      expect(await pg.stop()).toMatch(/still be running/);
      expect(calls).toEqual([]);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("a pg_ctl stop that timed out fails cleanup though status then says 3 and the port is open (DER-96)", async () => {
    await withOpenPort(async (port) => {
      const { pg, dir, running } = fakePg({ stop: "timeout", status: 3 }, { port });
      await pg.start();
      running();
      const error = await pg.stop();
      expect(error).toMatch(/pg_ctl stop .* did not finish within 90s/);
      expect(error).toMatch(new RegExp(`port ${port} is still open`));
      expect(error).toMatch(/still be running/);
      await expect(rejects(() => pg.reset())).rejects.toThrow(/did not finish within 90s/);
      expect(fs.existsSync(join(dir, "data", "postmaster.pid"))).toBe(true);
    });
  });

  it("a pg_ctl stop that timed out fails cleanup even when the port is then closed (DER-96)", async () => {
    const { pg, running } = fakePg({ stop: "timeout", status: 3 }, { port: await closedPort() });
    await pg.start();
    running();
    expect(await pg.stop()).toMatch(/pg_ctl stop .* did not finish within 90s/);
  });

  it("a pg_ctl status that timed out fails cleanup (DER-96)", async () => {
    const { pg, running } = fakePg({ status: "timeout" }, { port: await closedPort() });
    await pg.start();
    running();
    expect(await pg.stop()).toMatch(/pg_ctl status did not finish within 15s/);
  });

  it("status 3 is no proof while the gate's port is open; the data folder stays (DER-96)", async () => {
    await withOpenPort(async (port) => {
      const { pg, dir, running } = fakePg({ stop: 0, status: 3 }, { port });
      await pg.start();
      running();
      expect(await pg.stop()).toMatch(new RegExp(`port ${port} is still open`));
      await expect(rejects(() => pg.reset())).rejects.toThrow(/still open/);
      expect(fs.existsSync(join(dir, "data"))).toBe(true);
    });
  });

  it("checks the port before removing a stale postmaster.pid; a second reset still keeps the data (DER-96)", async () => {
    await withOpenPort(async (port) => {
      const { pg, calls, data, running, setProcess } = fakePg({ status: 3 }, { port });
      running();
      fs.writeFileSync(join(data, "PG_VERSION"), "15\n");
      setProcess(null);
      await expect(rejects(() => pg.reset())).rejects.toThrow(/still be running/);
      expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(true);
      await expect(rejects(() => pg.reset())).rejects.toThrow(/still be running/);
      expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(true);
      expect(fs.existsSync(join(data, "PG_VERSION"))).toBe(true);
      expect(calls).toEqual([]);
    });
  });

  it.each([
    ["the process lookup failed", "fail" as const],
    ["the PID's program is one Windows does not show", { exe: "", created: STARTED * 1000 + 300 }],
  ])(
    "keeps postmaster.pid and the data folder when it cannot tell: %s (DER-96)",
    async (_name, proc) => {
      const { pg, calls, data, running, setProcess } = fakePg(
        { status: 3 },
        { port: await closedPort() },
      );
      running();
      fs.writeFileSync(join(data, "PG_VERSION"), "15\n");
      setProcess(proc);
      await expect(rejects(() => pg.reset())).rejects.toThrow(/cannot tell/);
      await expect(rejects(() => pg.reset())).rejects.toThrow(/cannot tell/);
      expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(true);
      expect(fs.existsSync(join(data, "PG_VERSION"))).toBe(true);
      expect(calls).toEqual([]);
    },
  );

  it.each<[string, { pid?: string; stamp?: string | null }]>([
    ["a negative PID (single-user postgres)", { pid: "-123" }],
    ["a non-numeric PID", { pid: "12x" }],
    ["a hexadecimal PID", { pid: "0x7B" }],
    ["a PID in exponent form", { pid: "1.23e2" }],
    ["a live PID with a blank start time", { stamp: "" }],
    ["a live PID with a whitespace start time", { stamp: " " }],
    ["a live PID with an invalid start time", { stamp: "soon" }],
    ["a live PID with a fractional start time", { stamp: `${STARTED}.5` }],
    ["a live PID with a start time in exponent form", { stamp: "1.765e9" }],
    ["a live PID with a negative start time", { stamp: `-${STARTED}` }],
    ["a live PID with no start-time line", { stamp: null }],
  ])(
    "an unparseable postmaster.pid is 'cannot tell', not stale: %s (DER-96)",
    async (_name, { pid = "123", stamp = String(STARTED) }) => {
      const port = await closedPort();
      const { pg, calls, data } = fakePg({ status: 3, stop: 0 }, { port });
      fs.mkdirSync(data, { recursive: true });
      const dataDir = data.replace(/\\/g, "/");
      const lines =
        stamp === null ? [pid, dataDir] : [pid, dataDir, stamp, String(port), "", PG_HOST, "ready"];
      fs.writeFileSync(join(data, "postmaster.pid"), `${lines.join("\n")}\n`);
      fs.writeFileSync(join(data, "PG_VERSION"), "15\n");
      await expect(rejects(() => pg.reset())).rejects.toThrow(/cannot tell/);
      await expect(rejects(() => pg.reset())).rejects.toThrow(/cannot tell/);
      expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(true);
      expect(fs.existsSync(join(data, "PG_VERSION"))).toBe(true);
      expect(calls).toEqual([]);
    },
  );

  it("an empty postmaster.pid (a crashed startup) refuses with how to recover (DER-96)", async () => {
    const { pg, calls, dir, data } = fakePg({ status: 3 }, { port: await closedPort() });
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(join(data, "postmaster.pid"), "");
    fs.writeFileSync(join(data, "PG_VERSION"), "15\n");
    const error = await rejects(() => pg.reset()).catch((e: Error) => e.message);
    expect(error).toMatch(/cannot tell/);
    expect(error).toContain(`confirm no process is using ${data}`);
    expect(error).toContain(`move the whole ${dir} folder aside`);
    expect(error).toContain(`to another name inside ${join(dir, "..")}`);
    expect(error).toMatch(/then re-run the gate/);
    expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(true);
    expect(fs.existsSync(join(data, "PG_VERSION"))).toBe(true);
    expect(calls).toEqual([]);
  });

  it.each<[string, (dataDir: string, port: number) => string, Info]>([
    ["no data folder or start time", (_d, port) => `123\n\n\n${port}\n`, null],
    ["no data folder", (_d, port) => `123\n\n${STARTED}\n${port}\n`, null],
    ["a whitespace-only data folder", (_d, port) => `123\n \n${STARTED}\n${port}\n`, null],
    ["a tab-only data folder", (_d, port) => `123\n\t\n${STARTED}\n${port}\n`, null],
    ["a whitespace-only PID", (d, port) => ` \n${d}\n${STARTED}\n${port}\n`, null],
    ["a whitespace-only start time", (d, port) => `123\n${d}\n \n${port}\n`, null],
    ["a whitespace-only port", (d) => `123\n${d}\n${STARTED}\n \n`, null],
    ["no port line", (d) => `123\n${d}\n${STARTED}\n`, null],
    ["a blank port line", (d) => `123\n${d}\n${STARTED}\n\n`, null],
    ["port 0", (d) => `123\n${d}\n${STARTED}\n0\n`, null],
    ["port 70000", (d) => `123\n${d}\n${STARTED}\n70000\n`, null],
    ["a non-numeric port", (d) => `123\n${d}\n${STARTED}\nfive\n`, null],
    ["a dead PID with a blank start time", (d, port) => `123\n${d}\n\n${port}\n`, null],
    ["a dead PID with a non-numeric start time", (d, port) => `123\n${d}\nsoon\n${port}\n`, null],
    ["a PID of 400 nines", (d, port) => `${"9".repeat(400)}\n${d}\n${STARTED}\n${port}\n`, null],
    ["a PID past 2^32", (d, port) => `4294967296\n${d}\n${STARTED}\n${port}\n`, null],
    ["a PID of 0", (d, port) => `0\n${d}\n${STARTED}\n${port}\n`, null],
    [
      "a start time past any date (live PID)",
      (d, port) => `123\n${d}\n9999999999999\n${port}\n`,
      { exe: POSTGRES_EXE, created: STARTED * 1000 + 300 },
    ],
    [
      "a start time of 400 nines (live PID)",
      (d, port) => `123\n${d}\n${"9".repeat(400)}\n${port}\n`,
      { exe: POSTGRES_EXE, created: STARTED * 1000 + 300 },
    ],
    [
      "a start time past any date (dead PID)",
      (d, port) => `123\n${d}\n9999999999999\n${port}\n`,
      null,
    ],
    [
      "a live PID whose creation time is no date",
      (d, port) => `123\n${d}\n${STARTED}\n${port}\n`,
      { exe: POSTGRES_EXE, created: 1e300 },
    ],
  ])(
    "a postmaster.pid that does not parse fully is 'cannot tell', with how to recover: %s (DER-96)",
    async (_name, file, proc) => {
      const port = await closedPort();
      const { pg, calls, dir, data, setProcess } = fakePg({ status: 3, stop: 0 }, { port });
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(join(data, "postmaster.pid"), file(data.replace(/\\/g, "/"), port));
      fs.writeFileSync(join(data, "PG_VERSION"), "15\n");
      setProcess(proc);
      for (let i = 0; i < 2; i++) {
        const error = await rejects(() => pg.reset()).then(
          () => "reset did not throw",
          (e: Error) => e.message,
        );
        expect(error).toMatch(/cannot tell/);
        expect(error).not.toMatch(/Invalid time value/);
        expect(error).toContain(`confirm no process is using ${data}`);
        expect(error).toContain(`move the whole ${dir} folder aside`);
      }
      expect(fs.existsSync(join(data, "postmaster.pid"))).toBe(true);
      expect(fs.existsSync(join(data, "PG_VERSION"))).toBe(true);
      expect(calls).toEqual([]);
    },
  );

  it.runIf(onWindows)(
    "a process lookup that fails or times out throws, never says 'not running' (DER-96)",
    async () => {
      await expect(processInfo(process.pid, testEnv(), 1)).rejects.toThrow(/did not finish/);
      const noPath = withVars(testEnv(), { PATH: "", Path: "" });
      await expect(processInfo(process.pid, noPath)).rejects.toThrow(/could not look up/);
    },
  );

  it("refuses a data folder with a postgresql.conf but no PG_VERSION, running no pg_ctl", async () => {
    const configOnly = (data: string) => {
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(
        join(data, "postgresql.conf"),
        "data_directory = 'C:/Program Files/PostgreSQL/15/data'\n",
      );
    };
    const left = fakePg({ status: 0 });
    left.running();
    configOnly(left.data);
    await expect(Promise.resolve().then(() => left.pg.reset())).rejects.toThrow(Refusal);
    expect(left.calls).toEqual([]);
    expect(fs.existsSync(join(left.data, "postmaster.pid"))).toBe(true);

    const fresh = fakePg({ status: 0 }, { initdb: configOnly });
    await expect(fresh.pg.start()).rejects.toThrow(Refusal);
    expect(await fresh.pg.stop()).toMatch(/PG_VERSION/);
    expect(fresh.calls).toEqual([]);
  });

  it.runIf(onWindows)("reads a live process's executable and start time", async () => {
    const t0 = Date.now();
    const child = idler(30_000);
    await new Promise((r) => setTimeout(r, 300));
    const info = await processInfo(child.pid!, testEnv());
    expect(info?.exe.toLowerCase()).toBe(process.execPath.toLowerCase());
    expect(Math.abs(info!.created - t0)).toBeLessThan(5000);
    expect(await processInfo(2 ** 31 - 2, testEnv())).toBeNull();
  });

  /** A script that records its PID in a file and never exits. */
  function hanger(dir: string) {
    const script = join(dir, "hang.js");
    const pidFile = join(dir, "hang.pids");
    fs.writeFileSync(
      script,
      `require("fs").appendFileSync(${JSON.stringify(pidFile)}, process.pid + "\\n");\nsetTimeout(() => {}, 60000);\n`,
    );
    const pids = () =>
      fs.existsSync(pidFile)
        ? fs.readFileSync(pidFile, "utf8").split("\n").filter(Boolean).map(Number)
        : [];
    return { script, pids };
  }

  it("a pg_ctl that never exits is given up at its deadline without blocking the gate", async () => {
    const dir = tempDir();
    const hang = hanger(dir);
    const tool = pgTool([process.execPath, hang.script], testEnv(), { path: join(dir, "pg.log") });
    let ticks = 0;
    const tick = setInterval(() => ticks++, 20);
    const t0 = Date.now();
    let status;
    try {
      status = await tool(["status", "-D", dir], { deadlineMs: 1500 });
    } finally {
      clearInterval(tick);
    }
    for (const pid of hang.pids()) started.push(pid);
    expect(status).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(6000);
    expect(ticks).toBeGreaterThan(10);
    await new Promise((r) => setTimeout(r, 300));
    expect(hang.pids().length).toBe(1);
    expect(hang.pids().filter(alive)).toEqual([]);
  });

  it("the gate exits non-zero, saying why, when pg_ctl start never exits", async () => {
    const dir = tempDir();
    const hang = hanger(dir);
    const lib = pathToFileURL(join(root, "scripts/merge-gate-lib.mjs")).href;
    const script = join(dir, "gate.mjs");
    const log = JSON.stringify(join(dir, "pg.log"));
    fs.writeFileSync(
      script,
      [
        `import { ThrowawayPostgres, gateEnv, pgTool } from ${JSON.stringify(lib)};`,
        `const env = gateEnv(process.env, { tmpDir: ${JSON.stringify(dir)} });`,
        `const tool = pgTool([process.execPath, ${JSON.stringify(hang.script)}], env, { path: ${log} });`,
        "const pg = new ThrowawayPostgres({",
        `  dir: ${JSON.stringify(join(dir, "pg"))}, logFile: ${log},`,
        `  pgCtl: tool, initdb: async () => 0, freePort: async () => ${await closedPort()},`,
        "  deadlines: { start: 1000, stop: 1000, status: 1000, initdb: 1000 },",
        "});",
        "let code = 0;",
        "try { await pg.start(); } catch (e) { console.log(`start: ${e.message}`); code = 1; }",
        "const stopError = await pg.stop();",
        "if (stopError) { console.log(`stop: ${stopError}`); code = 1; }",
        "process.exitCode = code;",
      ].join("\n"),
    );
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", timeout: 30_000 });
    for (const pid of hang.pids()) started.push(pid);
    expect(r.stdout).toMatch(/start: pg_ctl start did not finish within 1s/);
    expect(r.status).toBe(1);
    expect(Date.now() - t0).toBeLessThan(15_000);
    // runBounded kills the timed-out pg_ctl and returns without waiting for it to exit.
    const until = Date.now() + 2_000;
    while (hang.pids().filter(alive).length > 0 && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(hang.pids().filter(alive)).toEqual([]);
  });
});

describe("merge gate: step results (12)", () => {
  it("a step's result waits for the kill and names a descendant that survived it", async () => {
    const dir = tempDir();
    const survivor = 4_242_424;
    let root: { pid: number; at: number } | null = null;
    // A watcher that sees one descendant of the step's root, which no kill removes.
    const watch = () => {
      const listeners = new Set<(snap: unknown) => void>();
      return {
        onSnapshot: (fn: (snap: unknown) => void) => listeners.add(fn),
        onDeath: () => {},
        async next() {
          await new Promise((r) => setTimeout(r, 20));
          const rows = root ? [{ pid: survivor, ppid: root.pid, created: root.at }] : [];
          const snap = { at: Date.now(), rows };
          for (const fn of listeners) fn(snap);
          return snap;
        },
        stop() {},
      };
    };
    const procs = new Processes({
      env: testEnv(),
      watch: watch as never,
      killTracked: async () => false,
    });
    const spawnRoot = procs.spawn.bind(procs);
    procs.spawn = (...args: Parameters<typeof procs.spawn>) => {
      const child = spawnRoot(...args);
      root = { pid: child.pid!, at: Date.now() };
      return child;
    };
    const result = await runStep(procs, `"${process.execPath}" -e "0"`, {
      cwd: dir,
      env: testEnv(),
      logFile: join(dir, "step.log"),
      timeoutMs: 20_000,
      graceMs: 500,
    });
    expect(result.exitCode).toBe(0);
    expect(result.killFailed).toBe(String(survivor));
  });
});

describe("merge gate: result", () => {
  const pass = { id: "lint", exitCode: 0, ms: 1200 };

  it("passes only when every step exited 0", () => {
    expect(summarize([pass, { ...pass, id: "test" }])).toEqual({
      lines: ["PASS  lint  1.2s", "PASS  test  1.2s"],
      exitCode: 0,
    });
  });

  it.each([
    ["a failed step", { id: "test", exitCode: 1, ms: 3000, log: "F:\\logs\\test.log" }],
    ["a timed-out step", { id: "test", exitCode: 124, ms: 3000 }],
    ["a step with no exit code", { id: "test", exitCode: null, ms: 0 }],
    ["a skipped step", { id: "test", skipped: "install failed" }],
  ])("fails on %s", (_name, step) => {
    const { lines, exitCode } = summarize([pass, step]);
    expect(exitCode).toBe(1);
    expect(lines[1]).toMatch(/^(FAIL|SKIP) {2}test/);
  });

  it("names the failed step's log and exit code on its one line", () => {
    const { lines } = summarize([{ id: "test", exitCode: 1, ms: 3000, log: "F:\\logs\\test.log" }]);
    expect(lines).toEqual(["FAIL  test  3.0s, exit 1  (F:\\logs\\test.log)"]);
  });

  it("fails when nothing ran", () => {
    expect(summarize([]).exitCode).toBe(1);
  });
});

describe("merge gate: commit status (DER-89)", () => {
  const sha = "a".repeat(40);
  const other = "b".repeat(40);
  const token = `ghp_${"x".repeat(36)}`;
  const TOKEN_LIKE = /gh[opusr]_[A-Za-z0-9]{16,}|github_pat_/;
  const passed = [
    { id: "ci-steps", exitCode: 0, ms: 0 },
    { id: "install", exitCode: 0, ms: 1000 },
    { id: "test", exitCode: 0, ms: 60_000 },
    { id: "commit", exitCode: 0, ms: 0 },
    { id: "cleanup", exitCode: 0, ms: 0 },
  ];
  type Call = { args: string[]; quiet: boolean };

  /**
   * A fake gh that records each call: signed in, GitHub has `sha`, and every status post succeeds
   * unless `failPost` names its state.
   */
  function fakeGh({
    signedIn = true,
    installed = true,
    known = [sha],
    failPost = [] as string[],
  } = {}) {
    const calls: Call[] = [];
    const gh = async (args: string[], { quiet = false } = {}) => {
      calls.push({ args, quiet });
      if (!installed) return { status: null, stdout: "" };
      if (args[0] === "auth") return { status: signedIn ? 0 : 1, stdout: "" };
      if (args[0] === "api" && args[1].includes("/commits/")) {
        const want = args[1].split("/").pop()!;
        return known.includes(want)
          ? { status: 0, stdout: `${want}\n` }
          : { status: 1, stdout: "" };
      }
      const field = (name: string) =>
        args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
      const state = field("state")!;
      if (failPost.includes(state)) {
        return { status: 1, stdout: JSON.stringify({ message: `Server Error ${token}` }) };
      }
      return { status: 0, stdout: JSON.stringify({ state, context: field("context") }) };
    };
    const posts = () =>
      calls
        .filter((c) => c.args.includes("POST"))
        .map((c) => {
          const field = (name: string) =>
            c.args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
          return {
            path: c.args[3],
            state: field("state"),
            context: field("context"),
            description: field("description")!,
          };
        });
    return { gh, calls, posts };
  }

  function reporter(fake: ReturnType<typeof fakeGh>, enabled = true) {
    const lines: string[] = [];
    const status = new CommitStatus({
      enabled,
      gh: fake.gh as never,
      log: (line) => lines.push(line),
    });
    return { status, lines };
  }

  it("--post-status is off unless given, and needs a commit to gate", () => {
    expect(parseArgs(["HEAD"]).postStatus).toBe(false);
    expect(parseArgs(["HEAD", "--clean"]).postStatus).toBe(false);
    expect(parseArgs(["HEAD", "--post-status"]).postStatus).toBe(true);
    expect(() => parseArgs(["--clean", "--post-status"])).toThrow(/needs a commit/);
    expect(() => parseArgs(["HEAD", "--post"])).toThrow(/unknown option/);
  });

  it("with the flag off, a whole run, an interrupt and a failure post nothing", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake, false);
    await status.check();
    status.checkOrigin("https://github.com/someone/else.git");
    await status.start(sha);
    expect(await status.finish({ code: 0, head: sha, results: passed, ms: 1000 })).toBe(0);
    expect(await status.finish({ code: 1, head: null, results: [], ms: 1 })).toBe(1);
    await status.abandon();
    expect(fake.calls).toEqual([]);
  });

  it("posts pending when the run starts, then success after a full pass", async () => {
    const fake = fakeGh();
    const { status, lines } = reporter(fake);
    await status.check();
    await status.start(sha);
    expect(fake.posts()).toEqual([
      {
        path: `repos/${GATE_REPO}/statuses/${sha}`,
        state: "pending",
        context: "gate/underwraps",
        description: "gate running",
      },
    ]);
    expect(await status.finish({ code: 0, head: sha, results: passed, ms: 754_000 })).toBe(0);
    expect(fake.posts().map((p) => [p.state, p.description])).toEqual([
      ["pending", "gate running"],
      ["success", "passed in 12m34s"],
    ]);
    expect(lines.at(-1)).toMatch(/gate\/underwraps success posted/);
  });

  it("posts to the pinned repository, with the full SHA, and only after GitHub has the commit", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.start(sha);
    const [lookup, post] = fake.calls.map((c) => c.args);
    expect(lookup).toEqual([
      "api",
      `repos/DerekHertz/UnderWraps/commits/${sha}`,
      "--jq",
      ".sha",
      "--hostname",
      "github.com",
    ]);
    expect(post.slice(0, 4)).toEqual([
      "api",
      "--method",
      "POST",
      `repos/DerekHertz/UnderWraps/statuses/${sha}`,
    ]);
    await expect(reporter(fakeGh()).status.start(sha.slice(0, 12))).rejects.toThrow(/full SHA/);
  });

  it("posts failure naming the failed step, and never success after it", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.start(sha);
    const results = [
      ...passed.slice(0, 2),
      { id: "test", exitCode: 1, ms: 61_000, log: "F:\\gate\\logs\\test.log" },
      { id: "test:e2e", skipped: "install failed" },
      ...passed.slice(3),
    ];
    expect(await status.finish({ code: 1, head: sha, results, ms: 125_000 })).toBe(1);
    expect(await status.finish({ code: 0, head: sha, results: passed, ms: 1 })).toBe(0);
    await status.abandon();
    expect(fake.posts().map((p) => [p.state, p.description])).toEqual([
      ["pending", "gate running"],
      ["failure", "failed in 2m05s: test"],
    ]);
  });

  it.each([
    ["a non-zero exit", { code: 1, results: passed }],
    ["a failed cleanup", { code: 1, results: [...passed, { id: "cleanup", exitCode: 1, ms: 0 }] }],
    ["a skipped step", { code: 0, results: [...passed, { id: "e2e", skipped: "install failed" }] }],
    ["a step with no exit code", { code: 0, results: [...passed, { id: "e2e", exitCode: null }] }],
    ["no steps", { code: 0, results: [] }],
  ])("finalStatus is failure, not success, on %s", (_name, outcome) => {
    expect(finalStatus({ sha, head: sha, ms: 1000, ...outcome }).state).toBe("failure");
  });

  it("refuses success when the checked-out HEAD is not the posted SHA", async () => {
    expect(finalStatus({ sha, head: other, code: 0, results: passed, ms: 1000 })).toEqual({
      state: "failure",
      description: `failed in 0m01s: checked out ${other.slice(0, 12)}, not ${sha.slice(0, 12)}`,
    });
    expect(finalStatus({ sha, head: null, code: 0, results: passed, ms: 1000 }).state).toBe(
      "failure",
    );
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.start(sha);
    expect(await status.finish({ code: 0, head: other, results: passed, ms: 1000 })).toBe(1);
    expect(fake.posts().map((p) => p.state)).toEqual(["pending", "failure"]);
  });

  it("posts error once on an interrupted run, and nothing after it", async () => {
    const fake = fakeGh();
    const { status, lines } = reporter(fake);
    await status.start(sha);
    await status.abandon();
    await status.abandon();
    expect(await status.finish({ code: 0, head: sha, results: passed, ms: 1000 })).toBe(0);
    expect(fake.posts().map((p) => [p.state, p.description])).toEqual([
      ["pending", "gate running"],
      ["error", DID_NOT_FINISH],
    ]);
    expect(lines.at(-1)).toMatch(/error posted/);
  });

  it("posts error, not failure, for a run that crashed after pending", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.start(sha);
    expect(await status.finish({ code: 1, crashed: true, head: null, results: [], ms: 5 })).toBe(1);
    expect(fake.posts().map((p) => [p.state, p.description])).toEqual([
      ["pending", "gate running"],
      ["error", "gate did not finish"],
    ]);
  });

  it("an interrupt during the final post waits for it and posts nothing more", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.start(sha);
    const finishing = status.finish({ code: 0, head: sha, results: passed, ms: 1000 });
    await status.abandon();
    expect(await finishing).toBe(0);
    expect(fake.posts().map((p) => p.state)).toEqual(["pending", "success"]);
  });

  it("an interrupt before pending posts nothing", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.abandon();
    expect(fake.posts()).toEqual([]);
  });

  it("keeps every description within GitHub's 140 characters", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: `a-rather-long-step-name-${i}`,
      exitCode: 1,
      ms: 0,
    }));
    const { description } = finalStatus({
      sha,
      head: sha,
      code: 1,
      results: many,
      ms: 99 * 3_600_000,
    });
    expect(description.length).toBeLessThanOrEqual(140);
    expect(description).toMatch(/^failed in 5940m00s: a-rather-long-step-name-0, .*\.\.\.$/);
    expect(statusDescription("x".repeat(500))).toHaveLength(140);
    expect(statusDescription("short")).toBe("short");
  });

  it("refuses before the run when gh is missing or signed out", async () => {
    await expect(reporter(fakeGh({ installed: false })).status.check()).rejects.toThrow(
      /needs the GitHub CLI \(gh\), which could not run/,
    );
    const signedOut = fakeGh({ signedIn: false });
    await expect(reporter(signedOut).status.check()).rejects.toThrow(Refusal);
    await expect(reporter(fakeGh({ signedIn: false })).status.check()).rejects.toThrow(/signed in/);
    expect(signedOut.calls).toEqual([
      { args: ["auth", "status", "--hostname", "github.com"], quiet: true },
    ]);
    await reporter(fakeGh()).status.check();
  });

  it("refuses a commit GitHub does not have, posting nothing", async () => {
    const fake = fakeGh({ known: [] });
    const { status } = reporter(fake);
    await expect(status.start(sha)).rejects.toThrow(
      new RegExp(`github.com/${GATE_REPO} has no commit ${sha}.*push it first`),
    );
    await expect(status.start(sha)).rejects.toThrow(Refusal);
    expect(fake.posts()).toEqual([]);
    expect(await status.finish({ code: 2, head: null, results: [], ms: 0 })).toBe(2);
    await status.abandon();
    expect(fake.posts()).toEqual([]);
  });

  it("refuses when the pending post fails, and posts nothing after", async () => {
    const fake = fakeGh({ failPost: ["pending"] });
    const { status } = reporter(fake);
    await expect(status.start(sha)).rejects.toThrow(/could not post the pending/);
    expect(await status.finish({ code: 0, head: sha, results: passed, ms: 1 })).toBe(0);
    expect(fake.posts().map((p) => p.state)).toEqual(["pending"]);
  });

  it("exits non-zero and says so when the final status is not posted", async () => {
    const fake = fakeGh({ failPost: ["success", "failure"] });
    const { status, lines } = reporter(fake);
    await status.start(sha);
    expect(await status.finish({ code: 0, head: sha, results: passed, ms: 1000 })).toBe(1);
    expect(lines.at(-1)).toMatch(/success status was NOT posted.*still shows it pending/);
    const failing = reporter(fakeGh({ failPost: ["failure"] }));
    await failing.status.start(sha);
    expect(await failing.status.finish({ code: 1, head: sha, results: passed, ms: 1 })).toBe(1);
  });

  it("puts no token-like text in a status body or a log line", async () => {
    const fake = fakeGh({ failPost: ["success"] });
    const { status, lines } = reporter(fake);
    await status.start(sha);
    await status.finish({
      code: 1,
      head: sha,
      results: [{ id: `step-${token}`, exitCode: 1, ms: 0 }],
      ms: 0,
    });
    const failingGh = fakeGh({ failPost: ["success"] });
    const failing = reporter(failingGh);
    await failing.status.start(sha);
    await failing.status.finish({ code: 0, head: sha, results: passed, ms: 0 });
    for (const text of [
      ...fake.calls.flatMap((c) => c.args),
      ...lines,
      ...failing.lines,
      ...failingGh.calls.flatMap((c) => c.args),
    ]) {
      expect(text).not.toMatch(TOKEN_LIKE);
    }
    expect(failing.lines.at(-1)).toContain("[redacted]");
    expect(redact(`a ${token} b github_pat_${"y".repeat(30)}`)).toBe("a [redacted] b [redacted]");
  });

  it("redacts a token at the 200-character clip point or right after an underscore", async () => {
    // Obviously fake tokens, built here; none is a real credential.
    const atClip = `ghp_${"FakeTokenAtClip0".repeat(3)}`;
    const afterUnderscore = `ghs_${"FakeTokenAfterUs".repeat(3)}`;
    const patAfterUnderscore = `github_pat_${"FakePatAfterUs_0".repeat(3)}`;
    const fakes = [atClip, afterUnderscore, patAfterUnderscore];
    const messages = [
      `${"m".repeat(192)}${atClip} and more`,
      `step_${afterUnderscore} failed`,
      `run_${patAfterUnderscore} failed`,
    ];
    expect(messages[0].indexOf(atClip)).toBe(192);
    const texts: string[] = [];
    for (const message of messages) {
      const body = JSON.stringify({ message });
      const calls: string[][] = [];
      // GitHub has no such commit: the refusal carries GitHub's message.
      const missing = async (args: string[]) => {
        calls.push(args);
        return { status: 1, stdout: body };
      };
      const lines: string[] = [];
      const refusing = new CommitStatus({
        enabled: true,
        gh: missing as never,
        log: (l) => lines.push(l),
      });
      const err = await refusing.start(sha).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Refusal);
      texts.push((err as Error).message);
      // GitHub has the commit and takes pending, then rejects the final post with the message.
      const rejecting = async (args: string[]) => {
        calls.push(args);
        if (args.some((a) => a.includes("/commits/"))) return { status: 0, stdout: `${sha}\n` };
        if (args.includes("state=pending")) {
          return {
            status: 0,
            stdout: JSON.stringify({ state: "pending", context: STATUS_CONTEXT }),
          };
        }
        return { status: 1, stdout: body };
      };
      const posting = new CommitStatus({
        enabled: true,
        gh: rejecting as never,
        log: (l) => lines.push(l),
      });
      await posting.start(sha);
      expect(await posting.finish({ code: 0, head: sha, results: passed, ms: 0 })).toBe(1);
      expect(lines.at(-1)).toMatch(/NOT posted/);
      texts.push(...lines, ...calls.flat());
    }
    for (const text of texts) {
      for (const fake of fakes) {
        expect(text).not.toContain(fake.slice(0, 8));
      }
    }
    expect(texts.some((t) => t.includes("[redact"))).toBe(true);
    expect(redact(`x_${afterUnderscore}`)).toBe("x_[redacted]");
  });

  it("pins every gh call, the sign-in check, lookup and posts, to github.com", async () => {
    const fake = fakeGh();
    const { status } = reporter(fake);
    await status.check();
    await status.start(sha);
    await status.finish({ code: 0, head: sha, results: passed, ms: 0 });
    const interrupted = fakeGh();
    const second = reporter(interrupted);
    await second.status.start(sha);
    await second.status.abandon();
    const calls = [...fake.calls, ...interrupted.calls].map((c) => c.args);
    expect(calls.map((a) => a[0])).toEqual(["auth", "api", "api", "api", "api", "api", "api"]);
    for (const args of calls) {
      const at = args.indexOf("--hostname");
      expect(at, args.join(" ")).toBeGreaterThan(0);
      expect(args[at + 1]).toBe("github.com");
    }
  });

  it("runs gh through the bounded helper with no token variable in its env", async () => {
    const dir = tempDir();
    const fake = join(dir, "gh.cjs");
    fs.writeFileSync(
      fake,
      [
        "const names = Object.keys(process.env).filter((n) => /TOKEN|^GH_|^GITHUB_/i.test(n));",
        "console.log(JSON.stringify({ args: process.argv.slice(2), names }));",
      ].join("\n"),
    );
    const env = gateEnv({ ...process.env, GH_TOKEN: token, GITHUB_TOKEN: token }, { tmpDir: dir });
    const gh = ghRunner(env, { command: [process.execPath, fake] });
    const r = await gh(["api", "user"]);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(TOKEN_LIKE);
    const out = JSON.parse(r.stdout);
    expect(out.args).toEqual(["api", "user"]);
    expect(out.names.sort()).toEqual(["GH_NO_UPDATE_NOTIFIER", "GH_PROMPT_DISABLED"]);
    expect((await gh(["auth", "status"], { quiet: true })).stdout).toBe("");
  });

  it("stops a gh call at its deadline", async () => {
    const dir = tempDir();
    const hang = join(dir, "gh.cjs");
    fs.writeFileSync(hang, "setTimeout(() => {}, 60000);");
    const gh = ghRunner(testEnv(), { command: [process.execPath, hang], deadlineMs: 300 });
    const t0 = Date.now();
    const r = await gh(["auth", "status"]);
    expect(r.status).toBeNull();
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5_000);
    await expect(new CommitStatus({ enabled: true, gh, log: () => {} }).check()).rejects.toThrow(
      /did not answer/,
    );
  });

  it("posts only to origin's pinned repository", () => {
    expect(githubRepo("https://github.com/DerekHertz/UnderWraps.git")).toBe(GATE_REPO);
    expect(githubRepo("https://github.com/DerekHertz/UnderWraps")).toBe(GATE_REPO);
    expect(githubRepo("git@github.com:DerekHertz/UnderWraps.git")).toBe(GATE_REPO);
    expect(githubRepo("https://gitlab.com/DerekHertz/UnderWraps.git")).toBeNull();
    const { status } = reporter(fakeGh());
    status.checkOrigin("https://github.com/derekhertz/underwraps.git");
    expect(() => status.checkOrigin("https://github.com/someone/fork.git")).toThrow(Refusal);
    expect(() => status.checkOrigin("")).toThrow(/posts to DerekHertz\/UnderWraps/);
  });

  it("the script refuses --post-status with --clean before touching anything", () => {
    const script = join(root, "scripts/merge-gate.mjs");
    const r = spawnSync(
      process.execPath,
      [...noWrites(), script, "--clean", "--post-status", "--work-root", "F:\\gate\\UnderWraps"],
      { encoding: "utf8" },
    );
    expect(r.stderr).not.toContain("NO-WRITES");
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("--post-status needs a commit");
  });
});
