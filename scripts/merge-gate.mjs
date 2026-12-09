#!/usr/bin/env node
// Local merge gate: runs what CI (.github/workflows/ci.yml) runs on a pull request, in the same order,
// on one exact commit, in a git worktree under F:\gate\UnderWraps with its own node_modules, .next,
// temp folder and test output, and a throwaway Postgres cluster for the real-Postgres tests.
//
//   pnpm gate <ref|sha|pr-number> [--clean] [--post-status] [--work-root <dir>]   gate that commit
//   pnpm gate --clean [--work-root <dir>]                                         remove leftover build output
//
// --post-status (off by default) posts the result to GitHub as the commit status gate/underwraps
// on DerekHertz/UnderWraps (GATE_REPO): pending when the run starts, then success or failure, or
// error when the run is interrupted or crashes. It uses the gh CLI's own sign-in and refuses to
// start when gh is missing or signed out, origin is another repository, or GitHub does not have the
// commit. Success needs every step, cleanup included, to pass on the commit that was checked out.
// A final status that could not be posted makes the gate exit 1.
//
// The work root (default F:\gate\UnderWraps) must be F:\gate\UnderWraps or a folder inside it.
//
// check:migrations compares the commit with origin's main as it is now (CI's origin/<base_ref>),
// fetched with its history into this clone by SHA; no ref is written.
//
// The commit's ci.yml, setup action, .nvmrc and packageManager must match the pins in
// merge-gate-lib.mjs, and the local node and pnpm the pinned versions, or the gate fails before
// installing anything. After a pass it removes the worktree's build output; after a failure it keeps
// it for a look unless --clean is given. Logs stay in <work root>\logs. It kills every process its
// steps started (descendants included), and fails if one survives or something still holds an e2e
// port (3100-3102). Exit 0 every step passed, 1 a step failed or cleanup failed, 2 the gate refused to
// start (a work root outside F:\gate\UnderWraps, a junction in it, an unknown ref, another gate
// running), 130 interrupted.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE_BRANCH,
  CommitStatus,
  E2E_PORTS,
  OWNED,
  Processes,
  Refusal,
  ThrowawayPostgres,
  acquireLock,
  addCheckout,
  checkHead,
  checkNoHooks,
  checkOwned,
  checkWorkRoot,
  gateEnv,
  gatePlan,
  gateSpawnSync,
  ghRunner,
  gitRunner,
  lockName,
  minutes,
  parseArgs,
  pgTool,
  portHolders,
  prepareWorkRoot,
  processInfo,
  removeCheckout,
  resolveBase,
  resolveCommit,
  runStep,
  stepVars,
  summarize,
  toolDrift,
  withVars,
  workflowDrift,
} from "./merge-gate-lib.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORK_ROOT = "F:\\gate\\UnderWraps";
const STEP_TIMEOUT_MS = 40 * 60 * 1000;

/** The user's and machine's saved PLAYWRIGHT_BROWSERS_PATH and npm_config_cache. */
function machineEnv(env) {
  const ps =
    "$o=@{}; foreach($n in 'PLAYWRIGHT_BROWSERS_PATH','npm_config_cache'){ $v=[Environment]::GetEnvironmentVariable($n,'User'); if(-not $v){ $v=[Environment]::GetEnvironmentVariable($n,'Machine') }; if($v){ $o[$n]=$v } }; $o | ConvertTo-Json -Compress";
  const r = gateSpawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], {
    env,
    encoding: "utf8",
  });
  try {
    return JSON.parse(r.stdout || "{}") ?? {};
  } catch {
    return {};
  }
}

/** The local `node --version` and `pnpm --version` the steps will run, or null. */
function localTools(env, cwd) {
  const version = (command) => {
    const r = gateSpawnSync(command, [], { env, cwd, shell: true, encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  return { node: version("node --version"), pnpm: version("pnpm --version") };
}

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

/** pg_ctl.exe, initdb.exe or postgres.exe in the newest installed PostgreSQL, or null. */
function pgExe(exe) {
  try {
    return path.join(pgBin(), exe);
  } catch {
    return null;
  }
}

/** pgTool for `exe`, resolving to null (could not run) when no PostgreSQL is installed. */
function pgRunner(exe, env, log) {
  const file = pgExe(exe);
  return file ? pgTool([file], env, log) : async () => null;
}

function gatePaths(root) {
  return {
    root,
    wt: path.join(root, "checkout"),
    marker: path.join(root, "checkout.gate"),
    noHooks: path.join(root, "no-hooks"),
    tmp: path.join(root, "tmp"),
    pg: path.join(root, "pg"),
    logs: path.join(root, "logs"),
  };
}

/** Removes the worktree (node_modules, .next, test output), temp folder and Postgres data. */
async function removeBuildOutput(gate) {
  checkOwned(gate.paths.root, OWNED);
  await gate.pg.reset();
  removeCheckout(gate.paths, gate.git);
  fs.rmSync(gate.paths.tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  fs.mkdirSync(gate.paths.tmp, { recursive: true });
}

async function runGate(args, gate) {
  const { paths, git } = gate;
  const t0 = gate.t0;
  const sha = resolveCommit(args.target, git);
  const base = resolveBase(git);
  await gate.status.start(sha);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const logsDir = path.join(paths.logs, `${sha.slice(0, 8)}-${stamp}`);
  fs.mkdirSync(logsDir, { recursive: true });
  console.log(
    `gate ${args.target} -> ${sha}\n  base     origin ${BASE_BRANCH} -> ${base}\n  worktree ${paths.wt}\n  logs     ${logsDir}`,
  );

  const results = gate.results;
  const record = (r) => {
    results.push(r);
    console.log(summarize([r]).lines[0]);
  };
  const plan = gatePlan();
  const planned = ["ci-steps", ...plan.map((s) => s.id), "commit", "cleanup"];
  const finish = (lines = []) => {
    const summary = summarize(results, planned);
    console.log(
      `\n${[...summary.lines, ...lines].join("\n")}\ngate ${summary.exitCode ? "FAIL" : "PASS"} on ${sha} in ${minutes(Date.now() - t0)}`,
    );
    return summary.exitCode;
  };

  // The commit's own workflow must still run exactly the pinned steps and tools, or the gate is not CI.
  const show = (file) => git(["show", `${sha}:${file}`], { allowFail: true }) ?? "";
  const drift = [
    ...workflowDrift(show(".github/workflows/ci.yml"), show(".github/actions/setup/action.yml")),
    ...toolDrift(
      { nvmrc: show(".nvmrc"), packageJson: show("package.json") },
      localTools(gate.env, paths.root),
    ),
  ];
  const driftLog = path.join(logsDir, "ci-steps.log");
  fs.writeFileSync(driftLog, drift.join("\n") + "\n");
  record({ id: "ci-steps", exitCode: drift.length ? 1 : 0, ms: 0, log: driftLog });
  if (drift.length) {
    for (const line of drift) console.log(`  ${line}`);
    return finish(["CI drift: nothing installed or run"]);
  }

  await removeBuildOutput(gate);
  addCheckout(paths, sha, git);
  gate.pg.logFile = path.join(logsDir, "postgres.log");
  gate.pgSetupLog.path = path.join(logsDir, "postgres-setup.log");
  const env = gateEnv(process.env, {
    tmpDir: paths.tmp,
    checkout: paths.wt,
    noHooks: paths.noHooks,
    machine: machineEnv(gate.env),
  });

  let installed = false;
  for (const step of plan) {
    if (step.id !== "install" && !installed) {
      record({ id: step.id, skipped: "install failed" });
      continue;
    }
    const log = path.join(logsDir, `${step.id.replace(/:/g, "-")}.log`);
    let dbUrl = null;
    if (step.dbEnv.length) {
      try {
        dbUrl = await gate.pg.start();
      } catch (e) {
        console.log(`  throwaway Postgres: ${e.message}`);
        record({ id: step.id, exitCode: null, ms: 0, log: gate.pgSetupLog.path });
        const stopError = await gate.pg.stop();
        if (stopError) return abort(stopError);
        continue;
      }
    }
    const result = await runStep(gate.procs, step.command, {
      cwd: paths.wt,
      env: withVars(env, stepVars(step, { baseRef: base, dbUrl })),
      logFile: log,
      timeoutMs: step.timeoutMs ?? STEP_TIMEOUT_MS,
    });
    record({ id: step.id, log, ...result });
    if (result.killFailed) return abort(`could not kill ${step.id} (pid ${result.killFailed})`);
    if (step.id === "install") installed = result.exitCode === 0;
    if (step.dbEnv.length) {
      const stopError = await gate.pg.stop();
      if (stopError) return abort(stopError);
    }
  }

  try {
    gate.head = checkHead(paths.wt, sha, git);
    record({ id: "commit", exitCode: 0, ms: 0 });
  } catch (e) {
    console.log(`  ${e.message}`);
    record({ id: "commit", exitCode: 1, ms: 0 });
  }
  const problems = await gate.cleanup();
  for (const p of problems) console.log(`  ${p}`);
  record({ id: "cleanup", exitCode: problems.length ? 1 : 0, ms: 0 });

  const passed = summarize(results, planned).exitCode === 0;
  if (passed || args.clean) {
    try {
      await removeBuildOutput(gate);
    } catch (e) {
      record({ id: "remove", exitCode: 1, ms: 0 });
      return finish([`build output not removed: ${e.message}`]);
    }
    return finish([`build output removed (${paths.wt})`]);
  }
  return finish([`build output kept for a look: ${paths.wt} (pnpm gate --clean removes it)`]);

  function abort(problem) {
    console.log(`  ${problem}`);
    record({ id: "cleanup", exitCode: 1, ms: 0 });
    return finish(["stopped: a process or the throwaway cluster may still be running"]);
  }
}

async function main(argv) {
  let args;
  let root;
  try {
    args = parseArgs(argv, DEFAULT_WORK_ROOT);
    if (process.platform !== "win32") {
      checkWorkRoot(args.workRoot);
      throw new Refusal("the gate runs on Windows (work root under F:\\gate\\UnderWraps)");
    }
    root = prepareWorkRoot(args.workRoot);
  } catch (e) {
    console.error(`merge-gate: ${e.message}`);
    return 2;
  }

  // Nothing is killed, stopped or removed unless this gate holds the lock.
  let release;
  try {
    release = await acquireLock(lockName(root));
  } catch (e) {
    console.error(`merge-gate: ${e.message}`);
    return 2;
  }

  const paths = gatePaths(root);
  try {
    checkOwned(root, OWNED);
  } catch (e) {
    console.error(`merge-gate: ${e.message}`);
    await release();
    return 2;
  }
  try {
    checkNoHooks(paths.noHooks, { create: true });
  } catch (e) {
    console.error(`merge-gate: ${e.message}`);
    await release();
    return 2;
  }
  fs.mkdirSync(paths.tmp, { recursive: true });
  const env = gateEnv(process.env, { tmpDir: paths.tmp, noHooks: paths.noHooks });
  const pgSetupLog = { path: path.join(paths.logs, "postgres-setup.log") };
  fs.mkdirSync(paths.logs, { recursive: true });
  const gate = {
    paths,
    env,
    pgSetupLog,
    procs: new Processes({ env }),
    git: gitRunner(SCRIPT_DIR, env),
    status: new CommitStatus({ enabled: args.postStatus, gh: ghRunner(env) }),
    results: [],
    head: null,
    t0: Date.now(),
  };
  try {
    await gate.status.check();
    if (args.postStatus) gate.status.checkOrigin(gate.git(["remote", "get-url", "origin"]));
  } catch (e) {
    console.error(`merge-gate: ${e.message}`);
    await release();
    return 2;
  }
  // The setup and server logs move into the run's logs folder once there is one.
  gate.pg = new ThrowawayPostgres({
    dir: paths.pg,
    logFile: path.join(paths.logs, "postgres.log"),
    pgCtl: pgRunner("pg_ctl.exe", env, pgSetupLog),
    initdb: pgRunner("initdb.exe", env, pgSetupLog),
    postgresExe: pgExe("postgres.exe"),
    processInfo: (pid) => processInfo(pid, env),
    guard: () => checkOwned(root, OWNED),
    log: (message) => console.log(`  throwaway Postgres: ${message}`),
  });
  /**
   * Kills the gate's processes and their descendants, stops its cluster and checks the e2e ports;
   * returns what is wrong. Refuses all of it when an owned folder is a junction or link.
   */
  gate.cleanup = async () => {
    try {
      checkOwned(root, OWNED);
    } catch (e) {
      gate.procs.abandonAll();
      return [e.message, `left running: pid ${gate.procs.pids().join(", ") || "none"}`];
    }
    const problems = [];
    const left = await gate.procs.killAll();
    if (left.length) problems.push(`could not kill pid ${left.join(", ")}`);
    if (gate.procs.trackingError) problems.push(gate.procs.trackingError);
    const pgError = await gate.pg.stop();
    if (pgError) problems.push(pgError);
    try {
      for (const { port, pid } of await portHolders(E2E_PORTS, env)) {
        problems.push(`port ${port} is still held by pid ${pid} (not killed; stop it yourself)`);
      }
    } catch (e) {
      problems.push(`could not check ports ${E2E_PORTS.join(", ")}: ${e.message}`);
    }
    return problems;
  };

  const interrupted = async () => {
    // Claimed before cleanup, so a run that fails because cleanup killed it posts error, not failure.
    const abandoned = gate.status.abandon();
    for (const p of await gate.cleanup()) console.error(`merge-gate: ${p}`);
    await abandoned;
    await release();
    process.exit(130);
  };
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);

  let code;
  let crashed = false;
  try {
    gate.git(["rev-parse", "--show-toplevel"]);
    if (args.target) code = await runGate(args, gate);
    else {
      await removeBuildOutput(gate);
      console.log(`removed build output under ${root}`);
      code = 0;
    }
  } catch (e) {
    console.error(`merge-gate: ${e.message}`);
    code = e instanceof Refusal ? 2 : 1;
    crashed = true;
  } finally {
    const problems = await gate.cleanup();
    for (const p of problems) console.error(`merge-gate: ${p}`);
    if (problems.length && !code) code = 1;
    if (problems.length) gate.results.push({ id: "cleanup", exitCode: 1, ms: 0 });
    code = await gate.status.finish({
      code,
      crashed,
      results: gate.results,
      head: gate.head,
      ms: Date.now() - gate.t0,
    });
    await release();
  }
  return code;
}

process.exitCode = await main(process.argv.slice(2));
