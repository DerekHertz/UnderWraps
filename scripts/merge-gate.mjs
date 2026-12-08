#!/usr/bin/env node
// Local merge gate: runs what CI (.github/workflows/ci.yml) runs on a pull request, in the same order,
// on one exact commit, in a git worktree under F:\gate\UnderWraps with its own node_modules, .next,
// temp folder and test output, and a throwaway Postgres cluster for the real-Postgres tests.
//
//   pnpm gate <ref|sha|pr-number> [--clean] [--work-root F:\...]   gate that commit
//   pnpm gate --clean [--work-root F:\...]                          remove leftover build output
//
// After a pass it removes the worktree's build output; after a failure it keeps it for a look unless
// --clean is given. Logs stay in <work root>\logs. Exit 0 every step passed, 1 a step failed, 2 the
// gate refused to start (a work root off F:, an unknown ref, another gate running).

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  GATE_STEPS,
  INSTALL,
  checkWorkRoot,
  gateEnv,
  summarize,
  workflowDrift,
} from "./merge-gate-lib.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORK_ROOT = "F:\\gate\\UnderWraps";
const STEP_TIMEOUT_MS = 40 * 60 * 1000;
const BROWSERS = "pnpm exec playwright install chromium";

class Refusal extends Error {}

function git(args, cwd, { allowFail = false } = {}) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0 && !allowFail) {
    throw new Refusal(`git ${args.join(" ")}: ${(r.stderr || "").trim()}`);
  }
  return r.status === 0 ? r.stdout.trim() : null;
}

function parseArgs(argv) {
  const args = { clean: false, workRoot: DEFAULT_WORK_ROOT, target: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    else if (a === "--clean") args.clean = true;
    else if (a === "--work-root") args.workRoot = argv[++i] ?? "";
    else if (a.startsWith("-")) throw new Refusal(`unknown option ${a}`);
    else if (args.target) throw new Refusal(`unexpected argument ${a}`);
    else if (!/^[\w./@^~-]+$/.test(a)) throw new Refusal(`not a ref, SHA or PR number: ${a}`);
    else args.target = a;
  }
  if (!args.target && !args.clean) throw new Refusal("give a ref, SHA or PR number, or --clean");
  return args;
}

/** The commit to gate: a PR's head for a number, else the ref or SHA, fetched from origin if missing. */
function resolveCommit(target, repo) {
  if (/^\d+$/.test(target)) {
    git(["fetch", "--quiet", "origin", `refs/pull/${target}/head`], repo);
    return git(["rev-parse", "FETCH_HEAD^{commit}"], repo);
  }
  const local = git(["rev-parse", "--verify", "--quiet", `${target}^{commit}`], repo, {
    allowFail: true,
  });
  if (local) return local;
  git(["fetch", "--quiet", "origin", target], repo);
  return git(["rev-parse", "FETCH_HEAD^{commit}"], repo);
}

/** The user's and machine's saved PLAYWRIGHT_BROWSERS_PATH and npm_config_cache. */
function machineEnv() {
  const ps =
    "$o=@{}; foreach($n in 'PLAYWRIGHT_BROWSERS_PATH','npm_config_cache'){ $v=[Environment]::GetEnvironmentVariable($n,'User'); if(-not $v){ $v=[Environment]::GetEnvironmentVariable($n,'Machine') }; if($v){ $o[$n]=$v } }; $o | ConvertTo-Json -Compress";
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], {
    encoding: "utf8",
  });
  try {
    return JSON.parse(r.stdout || "{}") ?? {};
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------- processes

const running = new Set();

function killTree(pid) {
  spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
}

/** Processes whose command line contains any of `needles` (any case), not this one. */
function processesUnder(needles) {
  const list = needles.map((n) => `'${n.toLowerCase().replace(/'/g, "''")}'`).join(",");
  const ps = `$n=@(${list}); Get-CimInstance Win32_Process | Where-Object { $c=$_.CommandLine; $c -and -not $c.Contains('Get-CimInstance') -and ($n | Where-Object { $c.ToLower().Contains($_) }) } | ForEach-Object { $_.ProcessId }`;
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], {
    encoding: "utf8",
  });
  return (r.stdout || "")
    .split(/\r?\n/)
    .map(Number)
    .filter((pid) => pid && pid !== process.pid);
}

/** Kills every child the gate started and anything still running out of its folders. */
function killEverything(paths) {
  for (const pid of running) killTree(pid);
  running.clear();
  const needles = [paths.wt, paths.tmp, paths.pg];
  for (let round = 0; round < 3; round++) {
    const left = processesUnder(needles);
    if (!left.length) return [];
    for (const pid of left) killTree(pid);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  return processesUnder(needles);
}

function runLogged(command, { cwd, env, logFile }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const fd = fs.openSync(logFile, "w");
    fs.writeSync(fd, `$ ${command}\n# cwd ${cwd}\n`);
    const child = spawn(command, {
      cwd,
      env,
      shell: true,
      stdio: ["ignore", fd, fd],
      windowsHide: true,
    });
    running.add(child.pid);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, STEP_TIMEOUT_MS);
    const done = (code) => {
      clearTimeout(timer);
      running.delete(child.pid);
      fs.closeSync(fd);
      resolve({ exitCode: timedOut ? 124 : code, ms: Date.now() - started });
    };
    child.on("error", () => done(127));
    child.on("exit", (code) => done(code ?? 1));
  });
}

// ---------------------------------------------------------------- throwaway Postgres

function pgBin() {
  const root = "C:\\Program Files\\PostgreSQL";
  const versions = fs.existsSync(root)
    ? fs
        .readdirSync(root)
        .filter((v) => fs.existsSync(path.join(root, v, "bin", "pg_ctl.exe")))
        .sort((a, b) => Number(b) - Number(a))
    : [];
  if (!versions.length) throw new Error(`no PostgreSQL binaries under ${root}`);
  return path.join(root, versions[0], "bin");
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * A new cluster in <work root>\pg on a free port, trust auth on localhost only. It never touches
 * an installed PostgreSQL service: only the binaries are used.
 */
async function startPostgres(paths, env, logsDir) {
  const bin = pgBin();
  const data = path.join(paths.pg, "data");
  fs.rmSync(paths.pg, { recursive: true, force: true });
  fs.mkdirSync(paths.pg, { recursive: true });
  const log = fs.openSync(path.join(logsDir, "postgres-setup.log"), "w");
  const opts = { env, stdio: ["ignore", log, log], windowsHide: true };
  try {
    const init = spawnSync(
      path.join(bin, "initdb.exe"),
      ["-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-instructions"],
      opts,
    );
    if (init.status !== 0) throw new Error(`initdb exited ${init.status}`);
    const port = await freePort();
    const start = spawnSync(
      path.join(bin, "pg_ctl.exe"),
      [
        "-D",
        data,
        "-l",
        path.join(logsDir, "postgres.log"),
        "-o",
        `-p ${port} -c listen_addresses=localhost`,
        "-w",
        "-t",
        "60",
        "start",
      ],
      opts,
    );
    if (start.status !== 0) throw new Error(`pg_ctl start exited ${start.status}`);
    return { bin, data, url: `postgres://postgres:postgres@localhost:${port}/postgres` };
  } finally {
    fs.closeSync(log);
  }
}

function stopPostgres(pg, env) {
  spawnSync(path.join(pg.bin, "pg_ctl.exe"), ["-D", pg.data, "-m", "fast", "-w", "stop"], {
    env,
    stdio: "ignore",
    windowsHide: true,
  });
}

// ---------------------------------------------------------------- the gate

function gatePaths(workRoot) {
  return {
    root: workRoot,
    wt: path.join(workRoot, "checkout"),
    tmp: path.join(workRoot, "tmp"),
    pg: path.join(workRoot, "pg"),
    logs: path.join(workRoot, "logs"),
  };
}

/** Removes the worktree (node_modules, .next, test output), temp folder and Postgres data. */
function removeBuildOutput(paths, repo) {
  const left = killEverything(paths);
  if (left.length) throw new Error(`still running after kill: ${left.join(", ")}`);
  for (const dir of [paths.wt, paths.tmp, paths.pg]) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  git(["worktree", "prune"], repo);
}

function acquireLock(file) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: "wx" });
      return () => fs.rmSync(file, { force: true });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = Number(fs.readFileSync(file, "utf8"));
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {}
      if (alive) throw new Refusal(`another gate (pid ${pid}) holds ${file}`);
      fs.rmSync(file, { force: true });
    }
  }
  throw new Refusal(`could not take ${file}`);
}

const minutes = (ms) =>
  `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}s`;

async function runGate(args, paths, repo) {
  const t0 = Date.now();
  const sha = resolveCommit(args.target, repo);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const logsDir = path.join(paths.logs, `${sha.slice(0, 8)}-${stamp}`);
  removeBuildOutput(paths, repo);
  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(paths.tmp, { recursive: true });
  console.log(`gate ${args.target} -> ${sha}\n  worktree ${paths.wt}\n  logs     ${logsDir}`);
  git(["worktree", "add", "--quiet", "--detach", paths.wt, sha], repo);

  const env = gateEnv(process.env, { tmpDir: paths.tmp, machine: machineEnv() });
  const results = [];
  const record = (r) => {
    results.push(r);
    console.log(summarize([r]).lines[0]);
  };
  const run = async (id, command, stepEnv = env) => {
    const log = path.join(logsDir, `${id.replace(/:/g, "-")}.log`);
    record({
      id,
      log,
      ...(await runLogged(command, { cwd: paths.wt, env: stepEnv, logFile: log })),
    });
  };

  let pg = null;
  try {
    // The commit's own workflow must still run exactly these steps, or the gate is not CI.
    const drift = workflowDrift(
      fs.readFileSync(path.join(paths.wt, ".github/workflows/ci.yml"), "utf8"),
    );
    const driftLog = path.join(logsDir, "ci-steps.log");
    fs.writeFileSync(driftLog, drift.join("\n") + "\n");
    record({ id: "ci-steps", exitCode: drift.length ? 1 : 0, ms: 0, log: driftLog });

    await run("install", INSTALL);
    const installed = results.at(-1).exitCode === 0;
    if (installed && GATE_STEPS.some((s) => s.browsers)) await run("browsers", BROWSERS);

    for (const step of GATE_STEPS) {
      const id = step.command.replace(/^pnpm /, "");
      if (!installed) {
        record({ id, skipped: "install failed" });
        continue;
      }
      let stepEnv = env;
      if (step.services.includes("postgres")) {
        try {
          pg = await startPostgres(paths, env, logsDir);
          stepEnv = { ...env, TEST_POSTGRES_URL: pg.url };
        } catch (e) {
          record({ id, exitCode: null, ms: 0, log: path.join(logsDir, "postgres-setup.log") });
          console.log(`  throwaway Postgres: ${e.message}`);
          continue;
        }
      }
      await run(id, step.command, stepEnv);
      if (pg) {
        stopPostgres(pg, env);
        pg = null;
      }
    }
  } finally {
    if (pg) stopPostgres(pg, env);
    const left = killEverything(paths);
    if (left.length) record({ id: "cleanup", exitCode: 1, ms: 0, log: `still running: ${left}` });
  }

  const { lines, exitCode } = summarize(results);
  if (exitCode === 0 || args.clean) {
    removeBuildOutput(paths, repo);
    lines.push(`build output removed (${paths.wt})`);
  } else lines.push(`build output kept for a look: ${paths.wt} (pnpm gate --clean removes it)`);
  console.log(
    `\n${lines.join("\n")}\ngate ${exitCode ? "FAIL" : "PASS"} on ${sha} in ${minutes(Date.now() - t0)}`,
  );
  return exitCode;
}

async function main(argv) {
  let release = null;
  let paths = null;
  try {
    const args = parseArgs(argv);
    if (process.platform !== "win32") {
      checkWorkRoot(args.workRoot);
      throw new Refusal("the gate runs on Windows (work root on F:)");
    }
    const workRoot = checkWorkRoot(args.workRoot, (p) => {
      fs.mkdirSync(p, { recursive: true });
      return fs.realpathSync.native(p);
    });
    paths = gatePaths(workRoot);
    const repo = git(["rev-parse", "--show-toplevel"], SCRIPT_DIR);
    release = acquireLock(path.join(workRoot, "gate.lock"));
    const stop = () => {
      killEverything(paths);
      release?.();
      process.exit(130);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    if (!args.target) {
      removeBuildOutput(paths, repo);
      console.log(`removed build output under ${workRoot}`);
      return 0;
    }
    return await runGate(args, paths, repo);
  } catch (e) {
    if (paths) killEverything(paths);
    console.error(`merge-gate: ${e.message}`);
    return e instanceof Refusal || !paths ? 2 : 1;
  } finally {
    release?.();
  }
}

process.exitCode = await main(process.argv.slice(2));
