import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CI_PIN,
  INSTALL,
  PG_HOST,
  Processes,
  Refusal,
  ThrowawayPostgres,
  acquireLock,
  addCheckout,
  checkHead,
  checkWorkRoot,
  gateEnv,
  gatePlan,
  gitRunner,
  lockName,
  pgStartArgs,
  pgUrl,
  prepareWorkRoot,
  removeCheckout,
  resolveCommit,
  runStep,
  summarize,
  workflowDrift,
} from "./merge-gate-lib.mjs";

const root = join(__dirname, "..");
const read = (file: string) => fs.readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");
const ci = read(".github/workflows/ci.yml");
const setup = read(".github/actions/setup/action.yml");
const onWindows = process.platform === "win32";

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
      "lint",
      "format:check",
      "typecheck",
      "test",
      "browsers",
      "test:e2e",
    ]);
    expect(gatePlan()[0].command).toBe(INSTALL);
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
    ["invalid YAML", edited("jobs:\n", "jobs:\n  - [\n")],
    ["an empty workflow", ""],
  ])("reports drift: %s", (_name, text) => {
    expect(workflowDrift(text, setup)).not.toEqual([]);
  });

  it("reports drift in the setup action's install", () => {
    expect(workflowDrift(ci, edited(INSTALL, "pnpm install", setup))).not.toEqual([]);
    expect(workflowDrift(ci, "")).not.toEqual([]);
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
    const git = gitRunner(work, process.env);
    expect(resolveCommit("origin/main", git)).toBe(b);
    expect(resolveCommit("main", git)).toBe(b);
    expect(resolveCommit("7", git)).toBe(b);
    expect(resolveCommit(a, git)).toBe(a);
    expect(fs.existsSync(join(work, ".git", "FETCH_HEAD"))).toBe(false);
    expect(g(work, "cat-file", "-t", b)).toBe("commit");
    expect(() => resolveCommit("no-such-branch", git)).toThrow(Refusal);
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
      TEMP: tmpDir,
      TMP: tmpDir,
      TMPDIR: tmpDir,
    });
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

  it("the script exits 2 before touching anything when the work root is off F:\\gate", () => {
    const script = join(root, "scripts/merge-gate.mjs");
    for (const dir of ["D:\\gate\\UnderWraps", "C:\\gate\\UnderWraps", "F:\\gate\\..\\x"]) {
      const r = spawnSync(process.execPath, [script, "HEAD", "--work-root", dir], {
        encoding: "utf8",
      });
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("work root must be a folder under F:\\gate");
    }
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
    const git = gitRunner(repo, process.env);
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

describe("merge gate: processes (8, 12)", () => {
  it("kills only the processes it started", async () => {
    const bystander = idler(30_000, "F:\\gate\\UnderWraps\\checkout-backup");
    const procs = new Processes();
    const own = procs.spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    started.push(own.pid!);
    expect(await procs.killAll(10_000)).toEqual([]);
    expect(own.exitCode !== null || own.signalCode !== null).toBe(true);
    expect(alive(bystander.pid!)).toBe(true);
  });

  it("reports a process it could not kill", async () => {
    const procs = new Processes({ kill: () => false });
    const own = procs.spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], {
      stdio: "ignore",
    });
    started.push(own.pid!);
    expect(await procs.killAll(200)).toEqual([own.pid]);
  });

  it("a step whose timeout kill fails returns instead of hanging", async () => {
    const dir = tempDir();
    const procs = new Processes({ kill: () => false });
    const t0 = Date.now();
    const result = await runStep(procs, `"${process.execPath}" -e "setTimeout(() => {}, 5000)"`, {
      cwd: dir,
      env: process.env,
      logFile: join(dir, "step.log"),
      timeoutMs: 200,
      graceMs: 300,
    });
    for (const pid of procs.pids()) started.push(pid);
    expect(result.exitCode).toBe(124);
    expect(result.killFailed).toBeTruthy();
    expect(Date.now() - t0).toBeLessThan(4000);
  });
});

describe("merge gate: throwaway Postgres (9, 10)", () => {
  /** A fake pg_ctl: answers from `codes` by subcommand and records every call. */
  function fakePg(codes: Record<string, number>) {
    const calls: string[] = [];
    const dir = join(tempDir(), "pg");
    const pg = new ThrowawayPostgres({
      dir,
      logFile: join(dir, "..", "pg.log"),
      initdb: () => 0,
      pgCtl: (args: string[]) => {
        const sub = args.find((a) => ["start", "stop", "status"].includes(a))!;
        calls.push(sub);
        return codes[sub] ?? 0;
      },
      freePort: async () => 54329,
    });
    return { pg, calls, dir };
  }

  it("binds and connects on 127.0.0.1 only", () => {
    expect(PG_HOST).toBe("127.0.0.1");
    expect(new URL(pgUrl(5433)).hostname).toBe(PG_HOST);
    expect(pgStartArgs("F:\\d", 5433, "F:\\l")).toContain(`-p 5433 -c listen_addresses=${PG_HOST}`);
  });

  it("stops the cluster even when the start failed or timed out", async () => {
    const { pg, calls } = fakePg({ start: 1, status: 0 });
    await expect(pg.start()).rejects.toThrow(/pg_ctl start/);
    expect(pg.stop()).toBeNull();
    expect(calls).toContain("stop");
  });

  it("reports a stop that left the cluster running", async () => {
    const { pg } = fakePg({ stop: 1, status: 0 });
    expect(await pg.start()).toBe(pgUrl(54329));
    expect(pg.stop()).toMatch(/still be running/);
  });

  it("stops a live cluster an earlier gate left in its folder before removing it", async () => {
    const { pg, calls, dir } = fakePg({ status: 0, stop: 1 });
    fs.mkdirSync(join(dir, "data"), { recursive: true });
    fs.writeFileSync(join(dir, "data", "postmaster.pid"), "123\n");
    expect(() => pg.reset()).toThrow(/still be running/);
    expect(fs.existsSync(join(dir, "data", "postmaster.pid"))).toBe(true);
    expect(calls).toEqual(["status", "stop", "status"]);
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
