// The parts of scripts/merge-gate.mjs that tests can drive (scripts/merge-gate.test.ts): the CI pin
// and drift check, the step plan, the environment, the work root, the commit and its worktree, the
// lock, the gate's own processes, and the throwaway Postgres cluster.
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { load as loadYaml } from "js-yaml";

/** The gate will not start: bad arguments, an unsafe work root, an unknown ref, a held lock. */
export class Refusal extends Error {}

// ---------------------------------------------------------------- what CI runs

/** The setup action's install (.github/actions/setup/action.yml). */
export const INSTALL = "pnpm install --frozen-lockfile";
/** What the gate runs where CI installs Chromium with its OS packages (Linux only). */
export const BROWSERS = "pnpm exec playwright install chromium";

const DRAFTS = "github.event.pull_request.draft != true";
const PLAYWRIGHT_VERSION = `echo "version=$(node -p "require('@playwright/test/package.json').version")" >> "$GITHUB_OUTPUT"`;

/**
 * A pinned step: what CI has (`step`, compared without `name`, `with` or an action's version) and
 * what the gate does for it: `run` runs the same command, `browsers` installs Chromium, `install`
 * is the install, `ci-only` is runner plumbing the gate has no use for.
 */
const run = (command, gate = "run", extra = {}) => ({ step: { run: command, ...extra }, gate });
const uses = (action, extra = {}) => ({ step: { uses: action, ...extra }, gate: "ci-only" });
const CHECKOUT = uses("actions/checkout");
const SETUP = uses("./.github/actions/setup");

/**
 * @typedef {{ step: Record<string, string>, gate: string }} PinnedStep
 * @typedef {{ job: string, if: string, pushOnly?: boolean, services?: string[],
 *   env?: Record<string, string>, steps?: PinnedStep[] }} PinnedJob
 */

/**
 * Every job in .github/workflows/ci.yml, in file order. A required job pins its `if`, services, env
 * and every step; a push-only job pins only its `if`. Anything else in the file is drift.
 */
/** @type {PinnedJob[]} */
export const CI_PIN = [
  { job: "lint", if: DRAFTS, steps: [CHECKOUT, SETUP, run("pnpm lint"), run("pnpm format:check")] },
  { job: "typecheck", if: DRAFTS, steps: [CHECKOUT, SETUP, run("pnpm typecheck")] },
  {
    job: "unit",
    if: DRAFTS,
    services: ["postgres"],
    env: { TEST_POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/postgres" },
    steps: [CHECKOUT, SETUP, run("pnpm test")],
  },
  {
    job: "e2e",
    if: DRAFTS,
    steps: [
      CHECKOUT,
      SETUP,
      run(PLAYWRIGHT_VERSION, "ci-only", { id: "playwright" }),
      uses("actions/cache", { id: "playwright-cache" }),
      run("pnpm exec playwright install --with-deps chromium", "browsers", {
        if: "steps.playwright-cache.outputs.cache-hit != 'true'",
      }),
      run("pnpm exec playwright install-deps chromium", "ci-only", {
        if: "steps.playwright-cache.outputs.cache-hit == 'true'",
      }),
      run("pnpm test:e2e"),
      uses("actions/upload-artifact", { if: "${{ !cancelled() }}" }),
    ],
  },
  { job: "verify", if: "github.event_name == 'push'", pushOnly: true },
];

/** The steps of .github/actions/setup/action.yml. @type {PinnedStep[]} */
export const SETUP_PIN = [
  uses("pnpm/action-setup"),
  uses("actions/setup-node"),
  { step: { run: INSTALL, shell: "bash" }, gate: "install" },
];

const WORKFLOW_KEYS = ["name", "run-name", "on", "permissions", "concurrency", "jobs"];
const JOB_KEYS = ["name", "if", "runs-on", "timeout-minutes", "services", "env", "steps"];

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** JSON with sorted keys, so two values compare by content. */
const canon = (v) =>
  JSON.stringify(v ?? null, (_k, x) =>
    isObject(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );

function normalizeStep(step) {
  if (!isObject(step)) return step;
  const rest = { ...step };
  delete rest.name;
  delete rest.with;
  if (typeof rest.uses === "string") rest.uses = rest.uses.replace(/@[^/]*$/, "");
  return rest;
}

function stepDrift(label, have, pinned, problems) {
  if (!Array.isArray(have)) {
    problems.push(`${label}: no steps`);
    return;
  }
  for (let i = 0; i < Math.max(have.length, pinned.length); i++) {
    const got = i < have.length ? canon(normalizeStep(have[i])) : "nothing";
    const want = i < pinned.length ? canon(pinned[i].step) : "nothing";
    if (got !== want) problems.push(`${label} step ${i + 1}: CI has ${got}, the gate pins ${want}`);
  }
}

function parse(text, file, problems) {
  try {
    const doc = loadYaml(text);
    if (isObject(doc)) return doc;
    problems.push(`${file} is empty or not a mapping`);
  } catch (e) {
    problems.push(`${file} is not valid YAML: ${String(e.message).split("\n")[0]}`);
  }
  return null;
}

/**
 * Each way the commit's ci.yml and setup action differ from CI_PIN and SETUP_PIN; empty when they
 * match. Invalid YAML, an unknown job, key or step, or a changed command, env, `if` or
 * working-directory is drift.
 */
export function workflowDrift(ciText, setupText, pin = CI_PIN, setupPin = SETUP_PIN) {
  const problems = [];
  const wf = parse(ciText, "ci.yml", problems);
  if (wf) {
    for (const key of Object.keys(wf)) {
      if (!WORKFLOW_KEYS.includes(key))
        problems.push(`ci.yml: workflow-level ${key} is not pinned`);
    }
    const jobs = isObject(wf.jobs) ? wf.jobs : {};
    const names = Object.keys(jobs);
    const pinned = pin.map((j) => j.job);
    if (canon(names) !== canon(pinned)) {
      problems.push(`ci.yml jobs: CI has [${names}], the gate pins [${pinned}]`);
    }
    for (const p of pin) {
      const job = jobs[p.job];
      if (!isObject(job)) continue;
      if ((job.if ?? null) !== p.if) {
        problems.push(`${p.job}: if is ${canon(job.if)}, the gate pins ${canon(p.if)}`);
      }
      if (p.pushOnly) continue;
      for (const key of Object.keys(job)) {
        if (!JOB_KEYS.includes(key)) problems.push(`${p.job}: job-level ${key} is not pinned`);
      }
      const services = isObject(job.services) ? Object.keys(job.services) : [];
      if (canon(services) !== canon(p.services ?? [])) {
        problems.push(`${p.job}: services [${services}], the gate provides [${p.services ?? []}]`);
      }
      if (canon(job.env ?? {}) !== canon(p.env ?? {})) {
        problems.push(`${p.job}: env ${canon(job.env ?? {})}, the gate pins ${canon(p.env ?? {})}`);
      }
      stepDrift(p.job, job.steps, p.steps, problems);
    }
  }
  const action = parse(setupText, "setup action", problems);
  if (action) stepDrift("setup action", action.runs?.steps, setupPin, problems);
  return problems;
}

/**
 * The gate's steps, from the pins: the install, then each required job's `run` and `browsers`
 * steps in file order. Throws when the install or any required job has no step, so the gate can
 * never pass on less than CI runs.
 * @param {PinnedJob[]} [pin]
 * @param {PinnedStep[]} [setupPin]
 */
export function gatePlan(pin = CI_PIN, setupPin = SETUP_PIN) {
  const steps = setupPin
    .filter((s) => s.gate === "install")
    .map((s) => ({ id: "install", job: "setup", command: s.step.run, dbEnv: [] }));
  for (const job of pin.filter((j) => !j.pushOnly)) {
    const dbEnv = (job.services ?? []).includes("postgres") ? Object.keys(job.env ?? {}) : [];
    for (const s of job.steps ?? []) {
      if (s.gate === "run") {
        steps.push({
          id: s.step.run.replace(/^pnpm /, ""),
          job: job.job,
          command: s.step.run,
          dbEnv,
        });
      } else if (s.gate === "browsers") {
        steps.push({ id: "browsers", job: job.job, command: BROWSERS, dbEnv: [] });
      }
    }
  }
  const missing = ["setup", ...pin.filter((j) => !j.pushOnly).map((j) => j.job)].filter(
    (job) => !steps.some((s) => s.job === job && s.id !== "browsers"),
  );
  if (missing.length) throw new Error(`the gate plan has no step for ${missing.join(", ")}`);
  return steps;
}

// ---------------------------------------------------------------- environment

/**
 * The only inherited variables a step, git or PowerShell sees: what Windows, Node, pnpm and git need
 * to find programs, the user's folders and the machine. No tokens, no NODE_* or GIT_* settings, no
 * database or app config. Compared in upper case, as Windows names are.
 */
const ALLOW = new Set(
  [
    "ALLUSERSPROFILE",
    "APPDATA",
    "COMMONPROGRAMFILES",
    "COMMONPROGRAMFILES(X86)",
    "COMMONPROGRAMW6432",
    "COMPUTERNAME",
    "COMSPEC",
    "HOME",
    "HOMEDRIVE",
    "HOMEPATH",
    "LOCALAPPDATA",
    "NUMBER_OF_PROCESSORS",
    "OS",
    "PATH",
    "PATHEXT",
    "PROCESSOR_ARCHITECTURE",
    "PROCESSOR_IDENTIFIER",
    "PROCESSOR_LEVEL",
    "PROCESSOR_REVISION",
    "PROGRAMDATA",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "PROGRAMW6432",
    "PSMODULEPATH",
    "PUBLIC",
    "SYSTEMDRIVE",
    "SYSTEMROOT",
    "USERDOMAIN",
    "USERNAME",
    "USERPROFILE",
    "WINDIR",
  ].map((n) => n.toUpperCase()),
);

/** Machine-level caches the gate may share, only while they are on F:. */
const SHARED_CACHES = ["PLAYWRIGHT_BROWSERS_PATH", "npm_config_cache"];

const onF = (p) => typeof p === "string" && /^[Ff]:[\\/]/.test(p);
const lower = (p) => path.win32.normalize(p).replace(/\\+$/, "").toLowerCase();

/** PATH without any node_modules\.bin entry except the gate checkout's own. */
export function cleanPath(value, checkout) {
  const own = checkout ? lower(path.win32.join(checkout, "node_modules", ".bin")) : null;
  return value
    .split(";")
    .filter((entry) => {
      if (!entry.trim()) return false;
      const p = lower(entry.trim());
      return !/(^|\\)node_modules\\\.bin$/.test(p) || p === own;
    })
    .join(";");
}

/**
 * The environment for every step, git call and PowerShell helper: the allowlist from `base`, PATH
 * cleaned for `checkout`, CI=1 as GitHub sets it, the gate's temp folder, git hooks pointed at the
 * empty `noHooks` folder, and the shared caches on F: from `base` or `machine` (the saved user env).
 * @param {Record<string, string | undefined>} base
 * @param {{ tmpDir: string, checkout?: string | null, noHooks?: string | null,
 *   machine?: Record<string, string> }} options
 * @returns {Record<string, string>}
 */
export function gateEnv(base, { tmpDir, checkout = null, noHooks = null, machine = {} }) {
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    if (ALLOW.has(key.toUpperCase()) && typeof value === "string") env[key] = value;
  }
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === "PATH") env[key] = cleanPath(env[key], checkout);
  }
  for (const name of SHARED_CACHES) {
    const lookup = (vars) =>
      Object.entries(vars).find(([k]) => k.toUpperCase() === name.toUpperCase())?.[1];
    const value = [lookup(base), lookup(machine)].find(onF);
    if (value) env[name] = value;
  }
  const hooks = noHooks
    ? { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: noHooks }
    : {};
  return {
    ...env,
    ...hooks,
    CI: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    FORCE_COLOR: "0",
    GIT_TERMINAL_PROMPT: "0",
    TEMP: tmpDir,
    TMP: tmpDir,
    TMPDIR: tmpDir,
  };
}

// ---------------------------------------------------------------- work root

export const GATE_BASE = "F:\\gate";

const under = (p, base) => lower(p).startsWith(`${lower(base)}\\`);

/** The work root, normalized, when it is a folder under `base` (F:\gate); a Refusal otherwise. */
export function checkWorkRoot(dir, base = GATE_BASE) {
  const refuse = () =>
    new Refusal(`work root must be a folder under ${base}\\, not ${dir || "(empty)"}`);
  if (typeof dir !== "string" || !/^[A-Za-z]:[\\/]/.test(dir)) throw refuse();
  const resolved = path.win32.normalize(dir).replace(/\\+$/, "");
  if (!under(resolved, base)) throw refuse();
  return resolved;
}

/**
 * Checks the work root, then creates what is missing, one folder at a time. Every folder from the
 * drive root down must be a real folder, not a junction or link, and the result must resolve to
 * itself. Returns the real path, which the gate uses everywhere after.
 */
export function prepareWorkRoot(dir, base = GATE_BASE) {
  const resolved = checkWorkRoot(dir, base);
  const chain = [];
  for (let p = resolved; ; p = path.win32.dirname(p)) {
    chain.unshift(p);
    if (path.win32.dirname(p) === p) break;
  }
  for (const p of chain) {
    let stat = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!stat) {
      if (!under(p, base) && lower(p) !== lower(base)) throw new Refusal(`${p} does not exist`);
      fs.mkdirSync(p);
      stat = fs.lstatSync(p);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Refusal(`work root path ${p} is a junction, link or file, not a folder`);
    }
  }
  const real = fs.realpathSync.native(resolved);
  if (lower(real) !== lower(resolved) || !under(real, base)) {
    throw new Refusal(`work root ${resolved} resolves to ${real}`);
  }
  return real;
}

// ---------------------------------------------------------------- git

/** Runs git in `cwd` with `env`; throws a Refusal on failure unless `allowFail`. */
export function gitRunner(cwd, env) {
  return (args, { allowFail = false } = {}) => {
    const r = spawnSync("git", args, { cwd, env, encoding: "utf8", windowsHide: true });
    if (r.status !== 0) {
      if (allowFail) return null;
      throw new Refusal(`git ${args.join(" ")}: ${(r.stderr || r.error?.message || "").trim()}`);
    }
    return r.stdout.trim();
  };
}

function remoteSha(git, ref) {
  const out = git(["ls-remote", "origin", ref, `${ref}^{}`]);
  const refs = new Map(
    out
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t").reverse()),
  );
  return refs.get(`${ref}^{}`) ?? refs.get(ref) ?? null;
}

/**
 * The commit to gate, as a full SHA that is present locally: a PR number is origin's
 * refs/pull/<n>/head, a branch or tag name (with or without origin/) is origin's current one, a full
 * SHA is itself, and anything else a local ref. Asks origin with ls-remote and fetches only that SHA,
 * so no shared FETCH_HEAD or stale remote-tracking ref decides what is tested.
 */
export function resolveCommit(target, git) {
  let sha = null;
  if (/^\d+$/.test(target)) sha = remoteSha(git, `refs/pull/${target}/head`);
  else if (/^[0-9a-f]{40}$/i.test(target)) sha = target.toLowerCase();
  else {
    const name = target.replace(/^origin\//, "");
    sha = remoteSha(git, `refs/heads/${name}`) ?? remoteSha(git, `refs/tags/${name}`);
    if (!sha && name === target) {
      sha = git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${target}^{commit}`], {
        allowFail: true,
      });
    }
  }
  if (!sha) throw new Refusal(`no commit for ${target} on origin or locally`);
  const present = () => git(["cat-file", "-e", `${sha}^{commit}`], { allowFail: true }) !== null;
  if (!present()) {
    git(["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", sha]);
    if (!present()) throw new Refusal(`fetched ${sha} from origin but it is not a commit`);
  }
  return sha;
}

/** Throws unless the worktree at `wt` has `sha` checked out. */
export function checkHead(wt, sha, git) {
  const head = git(["-C", wt, "rev-parse", "HEAD"], { allowFail: true });
  if (head !== sha) throw new Error(`${wt} is at ${head ?? "no commit"}, not ${sha}`);
}

/**
 * A detached worktree of `sha` at `paths.wt` with git hooks off, marked as the gate's by
 * `paths.marker`, and verified to be at `sha`.
 */
export function addCheckout(paths, sha, git) {
  fs.mkdirSync(paths.noHooks, { recursive: true });
  fs.writeFileSync(paths.marker, JSON.stringify({ path: paths.wt, sha }) + "\n");
  git([
    "-c",
    `core.hooksPath=${paths.noHooks}`,
    "worktree",
    "add",
    "--quiet",
    "--detach",
    paths.wt,
    sha,
  ]);
  checkHead(paths.wt, sha, git);
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * Removes the gate's worktree with `git worktree remove`, after deleting its ignored build output
 * (so git never walks pnpm's junctions). Refuses a folder without the gate's marker, one git does
 * not list as a worktree, and one with changes or untracked files. Never prunes other worktrees.
 */
export function removeCheckout(paths, git) {
  if (!fs.existsSync(paths.wt)) {
    fs.rmSync(paths.marker, { force: true });
    return;
  }
  let mark = null;
  try {
    mark = JSON.parse(fs.readFileSync(paths.marker, "utf8"));
  } catch {}
  if (!mark || typeof mark.path !== "string" || !samePath(mark.path, paths.wt)) {
    throw new Refusal(`${paths.wt} was not created by the gate; remove it yourself`);
  }
  const listed = git(["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length));
  if (!listed.some((p) => samePath(p, paths.wt))) {
    throw new Refusal(`${paths.wt} is not a git worktree of this repo; remove it yourself`);
  }
  const status = git(["-C", paths.wt, "status", "--porcelain", "--untracked-files=all"]);
  if (status) {
    throw new Refusal(
      `${paths.wt} has changes, so the gate leaves it: ${status.split("\n").slice(0, 3).join("; ")}`,
    );
  }
  const ignored = git([
    "-C",
    paths.wt,
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
    "-z",
  ]);
  for (const entry of ignored.split("\0").filter(Boolean)) {
    const target = path.resolve(paths.wt, entry);
    if (!under(target, paths.wt)) throw new Error(`refusing to delete ${target}`);
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
  git(["worktree", "remove", paths.wt]);
  fs.rmSync(paths.marker, { force: true });
}

// ---------------------------------------------------------------- lock

/** The lock for a work root: a named pipe the OS frees when its holder exits, so none go stale. */
export function lockName(workRoot) {
  const hash = crypto.createHash("sha256").update(workRoot.toLowerCase()).digest("hex");
  return `\\\\.\\pipe\\underwraps-gate-${hash.slice(0, 24)}`;
}

/** Takes the lock atomically, or rejects with a Refusal when another gate holds it. */
export function acquireLock(name) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", (e) =>
      reject(e.code === "EADDRINUSE" ? new Refusal(`another gate holds the lock ${name}`) : e),
    );
    server.listen(name, () => {
      server.unref();
      resolve(() => new Promise((done) => server.close(() => done())));
    });
  });
}

// ---------------------------------------------------------------- processes

function killTree(pid) {
  if (process.platform !== "win32") {
    try {
      process.kill(pid, "SIGKILL");
      return true;
    } catch {
      return false;
    }
  }
  const r = spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
    stdio: "ignore",
    windowsHide: true,
  });
  return r.status === 0;
}

const running = (child) => child.exitCode === null && child.signalCode === null;

/**
 * The processes the gate started, by PID. Kills only these trees (taskkill /T on a child that has
 * not exited, so its PID is still the child's), never anything found by name or command line.
 */
export class Processes {
  #children = new Set();
  #kill;
  constructor({ kill = killTree } = {}) {
    this.#kill = kill;
  }
  spawn(command, args, opts) {
    const child = spawn(command, args, opts);
    if (child.pid) this.#children.add(child);
    child.once("exit", () => this.#children.delete(child));
    return child;
  }
  pids() {
    return [...this.#children].map((c) => c.pid);
  }
  kill(child) {
    return running(child) ? this.#kill(child.pid) : true;
  }
  /** Kills every tree still running; returns the PIDs that had not exited after `graceMs`. */
  async killAll(graceMs = 15000) {
    const live = [...this.#children].filter(running);
    for (const child of live) this.kill(child);
    const exited = await Promise.all(live.map((child) => waitExit(child, graceMs)));
    return live.filter((_c, i) => !exited[i]).map((c) => c.pid);
  }
}

function waitExit(child, ms) {
  if (!running(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/**
 * Runs `command` in a shell with its output in `logFile`. On timeout it kills the tree and waits
 * `graceMs`; if the process is still there it returns `killFailed` instead of waiting forever.
 */
export function runStep(procs, command, { cwd, env, logFile, timeoutMs, graceMs = 30000 }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const fd = fs.openSync(logFile, "w");
    fs.writeSync(fd, `$ ${command}\n# cwd ${cwd}\n`);
    let timer = null;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fs.closeSync(fd);
      resolve({ ...result, ms: Date.now() - started });
    };
    const child = procs.spawn(command, [], {
      cwd,
      env,
      shell: true,
      stdio: ["ignore", fd, fd],
      windowsHide: true,
    });
    let timedOut = false;
    timer = setTimeout(() => {
      timedOut = true;
      procs.kill(child);
      timer = setTimeout(() => finish({ exitCode: 124, killFailed: child.pid }), graceMs);
    }, timeoutMs);
    child.on("error", () => finish({ exitCode: 127 }));
    child.on("exit", (code) => finish({ exitCode: timedOut ? 124 : (code ?? 1) }));
  });
}

// ---------------------------------------------------------------- throwaway Postgres

/** The one host the throwaway cluster listens on, the port probe binds, and the tests connect to. */
export const PG_HOST = "127.0.0.1";
export const pgUrl = (port) => `postgres://postgres:postgres@${PG_HOST}:${port}/postgres`;
export const pgStartArgs = (data, port, logFile) => [
  "-D",
  data,
  "-l",
  logFile,
  "-o",
  `-p ${port} -c listen_addresses=${PG_HOST}`,
  "-w",
  "-t",
  "60",
  "start",
];

/** A free TCP port on PG_HOST. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, PG_HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * A cluster in `dir`\data, run with the installed binaries only (never a PostgreSQL service or its
 * data). `pgCtl(args)` and `initdb(args)` return the exit status. Once a start is attempted, stop()
 * must run, whether the start worked or not.
 */
export class ThrowawayPostgres {
  constructor({ dir, logFile, pgCtl, initdb, freePort: probe = freePort }) {
    Object.assign(this, { dir, logFile, pgCtl, initdb, probe });
    this.data = path.join(dir, "data");
    this.live = false;
  }

  #stopped() {
    // pg_ctl status: 0 running, 3 not running, 4 no data folder.
    return this.pgCtl(["status", "-D", this.data]) !== 0;
  }

  #stop() {
    const status = this.pgCtl(["stop", "-D", this.data, "-m", "fast", "-w", "-t", "60"]);
    if (status === 0 || this.#stopped()) return null;
    return `pg_ctl stop -D ${this.data} exited ${status}; the cluster may still be running`;
  }

  /** Stops a cluster an earlier gate left running in `dir`, then removes `dir`. */
  reset() {
    if (fs.existsSync(path.join(this.data, "postmaster.pid")) && !this.#stopped()) {
      const error = this.#stop();
      if (error) throw new Error(error);
    }
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }

  /** A fresh cluster; returns its URL. */
  async start() {
    this.reset();
    fs.mkdirSync(this.dir, { recursive: true });
    const init = this.initdb([
      "-D",
      this.data,
      "-U",
      "postgres",
      "-A",
      "trust",
      "-E",
      "UTF8",
      "--no-instructions",
    ]);
    if (init !== 0) throw new Error(`initdb exited ${init}`);
    const port = await this.probe();
    this.live = true;
    const status = this.pgCtl(pgStartArgs(this.data, port, this.logFile));
    if (status !== 0) throw new Error(`pg_ctl start exited ${status}`);
    return pgUrl(port);
  }

  /** Stops the cluster if a start was attempted; returns an error message if it may still run. */
  stop() {
    if (!this.live) return null;
    const error = this.#stop();
    if (!error) this.live = false;
    return error;
  }
}

// ---------------------------------------------------------------- result

/**
 * One line per step and the gate's exit code: 0 only when there was at least one step, every step
 * exited 0, and every id in `planned` has a result. A skipped step, a step with no exit code or a
 * planned step that never ran fails the gate.
 */
export function summarize(results, planned = []) {
  const all = [
    ...results,
    ...planned
      .filter((id) => !results.some((r) => r.id === id))
      .map((id) => ({ id, exitCode: null, notRun: true })),
  ];
  const width = Math.max(0, ...all.map((r) => r.id.length));
  const lines = all.map((r) => {
    const status = r.skipped ? "SKIP" : r.exitCode === 0 ? "PASS" : "FAIL";
    const detail = r.notRun
      ? "not run"
      : r.skipped
        ? r.skipped
        : `${(r.ms / 1000).toFixed(1)}s${r.exitCode === 0 ? "" : `, exit ${r.exitCode ?? "none"}`}`;
    const log = status === "FAIL" && r.log ? `  (${r.log})` : "";
    return `${status}  ${r.id.padEnd(width)}  ${detail}${log}`;
  });
  const passed = all.length > 0 && all.every((r) => !r.skipped && r.exitCode === 0);
  return { lines, exitCode: passed ? 0 : 1 };
}
