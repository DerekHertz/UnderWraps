import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  CI_PIN,
  INSTALL,
  OWNED,
  PG_HOST,
  ProcessTree,
  Processes,
  Refusal,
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
  gitRunner,
  lockName,
  parseListeners,
  pgStartArgs,
  pgUrl,
  portHolders,
  prepareWorkRoot,
  removeCheckout,
  resolveCommit,
  runStep,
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

  it.each(["checkout", "pg", "tmp", "logs"])("refuses a junction at %s", (child) => {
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
      initdb: () => 0,
      pgCtl: (args: string[]) => {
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
  /** A fake pg_ctl: answers from `codes` by subcommand (null: it could not start) and records calls. */
  function fakePg(codes: Record<string, number | null>, port = 54329) {
    const calls: string[] = [];
    const dir = join(tempDir(), "pg");
    const pg = new ThrowawayPostgres({
      dir,
      logFile: join(dir, "..", "pg.log"),
      initdb: () => 0,
      pgCtl: (args: string[]) => {
        const sub = args.find((a) => ["start", "stop", "status"].includes(a))!;
        calls.push(sub);
        return sub in codes ? codes[sub] : 0;
      },
      freePort: async () => port,
    });
    const running = () => {
      fs.mkdirSync(join(dir, "data"), { recursive: true });
      fs.writeFileSync(join(dir, "data", "postmaster.pid"), "123\n");
    };
    return { pg, calls, dir, running };
  }
  /** A port on PG_HOST that nothing listens on. */
  async function closedPort() {
    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, PG_HOST, () => r()));
    const { port } = server.address() as net.AddressInfo;
    await new Promise((r) => server.close(r));
    return port;
  }

  it("binds and connects on 127.0.0.1 only", () => {
    expect(PG_HOST).toBe("127.0.0.1");
    expect(new URL(pgUrl(5433)).hostname).toBe(PG_HOST);
    expect(pgStartArgs("F:\\d", 5433, "F:\\l")).toContain(`-p 5433 -c listen_addresses=${PG_HOST}`);
  });

  it("stops the cluster even when the start failed or timed out", async () => {
    const { pg, calls } = fakePg({ start: 1, status: 3 });
    await expect(pg.start()).rejects.toThrow(/pg_ctl start/);
    expect(await pg.stop()).toBeNull();
    expect(calls).toContain("stop");
  });

  it("reports a stop that left the cluster running", async () => {
    const { pg } = fakePg({ stop: 1, status: 0 });
    expect(await pg.start()).toBe(pgUrl(54329));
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
    const closed = fakePg({ stop: null, status: null }, await closedPort());
    await closed.pg.start();
    expect(await closed.pg.stop()).toBeNull();

    const server = net.createServer();
    await new Promise<void>((r) => server.listen(0, PG_HOST, () => r()));
    try {
      const open = fakePg({ stop: null, status: null }, (server.address() as net.AddressInfo).port);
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
