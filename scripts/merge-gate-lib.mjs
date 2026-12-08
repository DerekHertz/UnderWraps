// The parts of scripts/merge-gate.mjs that tests can drive (scripts/merge-gate.test.ts): the CI pin
// and drift check, the step plan, the environment and the one way to start a process, the work root
// and the folders the gate owns, the commit and its worktree, the lock, the gate's own process trees,
// and the throwaway Postgres cluster.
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
 * A pinned step: what CI has (`step`, compared without `name`, an action's version, and `with`
 * unless `pinWith` is set) and what the gate does for it: `run` runs the same command, `browsers`
 * installs Chromium, `install` is the install, `ci-only` is runner plumbing the gate has no use for.
 */
const run = (command, gate = "run", extra = {}) => ({ step: { run: command, ...extra }, gate });
const uses = (action, extra = {}, pinWith = false) => ({
  step: { uses: action, ...extra },
  gate: "ci-only",
  pinWith,
});
const CHECKOUT = uses("actions/checkout");
const SETUP = uses("./.github/actions/setup");
const RUNNER = "ubuntu-latest";

/**
 * @typedef {{ step: Record<string, unknown>, gate: string, pinWith?: boolean }} PinnedStep
 * @typedef {{ job: string, if: string, pushOnly?: boolean, runsOn?: string,
 *   services?: Record<string, unknown>, env?: Record<string, string>, steps?: PinnedStep[] }} PinnedJob
 */

/**
 * Every job in .github/workflows/ci.yml, in file order. A required job pins its `if`, runner,
 * services (image, env, ports and options), env and every step; a push-only job pins only its `if`.
 * Anything else in the file is drift.
 */
/** @type {PinnedJob[]} */
export const CI_PIN = [
  {
    job: "lint",
    if: DRAFTS,
    runsOn: RUNNER,
    steps: [CHECKOUT, SETUP, run("pnpm lint"), run("pnpm format:check")],
  },
  { job: "typecheck", if: DRAFTS, runsOn: RUNNER, steps: [CHECKOUT, SETUP, run("pnpm typecheck")] },
  {
    job: "unit",
    if: DRAFTS,
    runsOn: RUNNER,
    services: {
      postgres: {
        image: "postgres:17",
        env: { POSTGRES_PASSWORD: "postgres" },
        ports: ["5432:5432"],
        options:
          "--health-cmd pg_isready --health-interval 2s --health-timeout 5s --health-retries 30",
      },
    },
    env: { TEST_POSTGRES_URL: "postgres://postgres:postgres@localhost:5432/postgres" },
    steps: [CHECKOUT, SETUP, run("pnpm test")],
  },
  {
    job: "e2e",
    if: DRAFTS,
    runsOn: RUNNER,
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

/**
 * The steps of .github/actions/setup/action.yml, with what each action is given: pnpm's version
 * comes from package.json's packageManager and Node's from .nvmrc (both pinned in TOOL_PIN).
 * @type {PinnedStep[]}
 */
export const SETUP_PIN = [
  uses("pnpm/action-setup", {}, true),
  uses("actions/setup-node", { with: { "node-version-file": ".nvmrc", cache: "pnpm" } }, true),
  { step: { run: INSTALL, shell: "bash" }, gate: "install" },
];

/** The Node (.nvmrc) and pnpm (package.json packageManager) CI installs, and the gate runs. */
export const TOOL_PIN = { node: "22", pnpm: "pnpm@12.23.0" };

const WORKFLOW_KEYS = ["name", "run-name", "on", "permissions", "concurrency", "jobs"];
const JOB_KEYS = ["name", "if", "runs-on", "timeout-minutes", "services", "env", "steps"];

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
/** JSON with sorted keys, so two values compare by content. */
const canon = (v) =>
  JSON.stringify(v ?? null, (_k, x) =>
    isObject(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );

function normalizeStep(step, pinWith = false) {
  if (!isObject(step)) return step;
  const rest = { ...step };
  delete rest.name;
  if (!pinWith) delete rest.with;
  if (typeof rest.uses === "string") rest.uses = rest.uses.replace(/@[^/]*$/, "");
  return rest;
}

function stepDrift(label, have, pinned, problems) {
  if (!Array.isArray(have)) {
    problems.push(`${label}: no steps`);
    return;
  }
  for (let i = 0; i < Math.max(have.length, pinned.length); i++) {
    const got = i < have.length ? canon(normalizeStep(have[i], pinned[i]?.pinWith)) : "nothing";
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
 * match. Invalid YAML, a job that is not a mapping, an unknown job, key or step, or a changed
 * command, env, `if`, runner, service, action input or working-directory is drift.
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
      if (!Object.hasOwn(jobs, p.job)) continue; // reported with the job names above
      const job = jobs[p.job];
      if (!isObject(job)) {
        problems.push(`${p.job}: the job is ${canon(job)}, not a mapping`);
        continue;
      }
      if ((job.if ?? null) !== p.if) {
        problems.push(`${p.job}: if is ${canon(job.if)}, the gate pins ${canon(p.if)}`);
      }
      if (p.pushOnly) continue;
      for (const key of Object.keys(job)) {
        if (!JOB_KEYS.includes(key)) problems.push(`${p.job}: job-level ${key} is not pinned`);
      }
      if ((job["runs-on"] ?? null) !== (p.runsOn ?? null)) {
        problems.push(
          `${p.job}: runs-on ${canon(job["runs-on"])}, the gate pins ${canon(p.runsOn)}`,
        );
      }
      if (canon(job.services ?? {}) !== canon(p.services ?? {})) {
        problems.push(
          `${p.job}: services ${canon(job.services ?? {})}, the gate pins ${canon(p.services ?? {})}`,
        );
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
 * Each way the commit's .nvmrc and packageManager (what the setup action installs) differ from
 * TOOL_PIN, and each way the local `node --version` and `pnpm --version` differ from it.
 * @param {{ nvmrc: string, packageJson: string }} files
 * @param {{ node: string | null, pnpm: string | null }} local
 */
export function toolDrift({ nvmrc, packageJson }, local, pin = TOOL_PIN) {
  const problems = [];
  const node = (nvmrc ?? "").trim();
  if (node !== pin.node) {
    problems.push(`.nvmrc: CI installs Node ${node || "(none)"}, the gate pins ${pin.node}`);
  }
  let pm = null;
  try {
    pm = JSON.parse(packageJson).packageManager ?? null;
  } catch {}
  if (pm !== pin.pnpm) {
    problems.push(
      `package.json packageManager: CI installs ${pm ?? "(none)"}, the gate pins ${pin.pnpm}`,
    );
  }
  if (/^v?(\d+)\./.exec(local.node ?? "")?.[1] !== pin.node) {
    problems.push(`local node is ${local.node ?? "missing"}, CI runs Node ${pin.node}`);
  }
  if (`pnpm@${local.pnpm}` !== pin.pnpm) {
    problems.push(`local pnpm is ${local.pnpm ?? "missing"}, CI runs ${pin.pnpm}`);
  }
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
    const dbEnv = Object.hasOwn(job.services ?? {}, "postgres") ? Object.keys(job.env ?? {}) : [];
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

/** PATH split as cmd.exe splits it: on `;`, except inside double quotes. */
function splitPath(value) {
  const entries = [""];
  let quoted = false;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if (ch === ";" && !quoted) entries.push("");
    else entries[entries.length - 1] += ch;
  }
  return entries;
}

/**
 * A PATH entry as Windows resolves it, for comparing: quotes and outer spaces removed, `/` read as
 * `\`, no `\\?\` prefix, trailing dots and spaces dropped from each name, `.` and `..` resolved,
 * no trailing `\`, lower case.
 */
export function pathKey(entry) {
  let p = entry.replace(/"/g, "").trim().replace(/\//g, "\\");
  p = p.replace(/^\\\\[?.]\\(?!unc\\)/i, "");
  p = p
    .split("\\")
    .map((name) => (name === "." || name === ".." ? name : name.replace(/[. ]+$/, "")))
    .join("\\");
  return path.win32
    .normalize(p || ".")
    .replace(/\\+$/, "")
    .toLowerCase();
}

/** The entry's real path (8.3 short names expanded, junctions followed) as a key, if it exists. */
function realKey(entry) {
  try {
    return pathKey(fs.realpathSync.native(entry.replace(/"/g, "").trim()));
  } catch {
    return null;
  }
}

const isBin = (key) => /(^|\\)node_modules\\\.bin$/.test(key);

/**
 * PATH without any node_modules\.bin entry except the gate checkout's own, each entry compared as
 * cmd.exe would find it: as written (see pathKey) and, when it exists, by its real path.
 */
export function cleanPath(value, checkout) {
  const own = checkout ? pathKey(path.win32.join(checkout, "node_modules", ".bin")) : null;
  return splitPath(value)
    .filter((entry) => {
      if (!entry.replace(/"/g, "").trim()) return false;
      const keys = [pathKey(entry), realKey(entry)].filter(Boolean);
      return !keys.some(isBin) || keys.every((k) => k === own);
    })
    .join(";");
}

const GATE_ENVS = new WeakSet();
const brand = (env) => (GATE_ENVS.add(env), env);
function assertGateEnv(env) {
  if (!GATE_ENVS.has(env)) {
    throw new Error("a gate process must start with the cleaned env (gateEnv)");
  }
}

/** `env` (from gateEnv) with `vars` added, still a cleaned env. */
export function withVars(env, vars) {
  assertGateEnv(env);
  return brand({ ...env, ...vars });
}

/** The only way the gate starts a process: hidden, with an env from gateEnv or withVars. */
export function gateSpawn(command, args, opts = {}) {
  assertGateEnv(opts.env);
  return spawn(command, args, { windowsHide: true, ...opts });
}

/** gateSpawn, waiting for the process. */
export function gateSpawnSync(command, args, opts = {}) {
  assertGateEnv(opts.env);
  return spawnSync(command, args, { windowsHide: true, ...opts });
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
  return brand({
    ...env,
    ...hooks,
    CI: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    FORCE_COLOR: "0",
    GIT_TERMINAL_PROMPT: "0",
    TEMP: tmpDir,
    TMP: tmpDir,
    TMPDIR: tmpDir,
  });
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

/** The folders under the work root the gate stops, kills in or removes. */
export const OWNED = ["checkout", "pg", path.join("pg", "data"), "tmp", "logs"];

const samePath = (a, b) =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

/**
 * Before any stop, kill or remove: the work root and every folder from it down to each of
 * `children` must be a real folder (a missing one ends that chain), with no junction, link or file
 * on the way, and resolve to itself. A Refusal otherwise.
 */
export function checkOwned(root, children = OWNED) {
  const check = (p) => {
    const stat = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!stat) return false;
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Refusal(
        `${p} is a junction, link or file; the gate stops, kills and removes nothing`,
      );
    }
    const real = fs.realpathSync.native(p);
    if (!samePath(real, p)) throw new Refusal(`${p} resolves to ${real}; the gate stops nothing`);
    return true;
  };
  if (!check(root)) throw new Refusal(`work root ${root} is missing`);
  for (const child of children) {
    let p = root;
    for (const name of child.split(/[\\/]/)) {
      p = path.join(p, name);
      if (!check(p)) break;
    }
  }
}

// ---------------------------------------------------------------- git

/** Runs git in `cwd` with `env`; throws a Refusal on failure unless `allowFail`. */
export function gitRunner(cwd, env) {
  return (args, { allowFail = false } = {}) => {
    const r = gateSpawnSync("git", args, { cwd, env, encoding: "utf8" });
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

const sameResolved = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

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
  if (!mark || typeof mark.path !== "string" || !sameResolved(mark.path, paths.wt)) {
    throw new Refusal(`${paths.wt} was not created by the gate; remove it yourself`);
  }
  const listed = git(["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice("worktree ".length));
  if (!listed.some((p) => sameResolved(p, paths.wt))) {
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

const isWindows = process.platform === "win32";
const running = (child) => child.exitCode === null && child.signalCode === null;

/** Lets the gate exit while `child` (one it could not kill) runs on. */
function abandon(child) {
  child.unref();
  for (const stream of [child.stdin, child.stdout, child.stderr]) stream?.unref?.();
}

/** `promise`, or `fallback` once `ms` have passed. */
function within(promise, ms, fallback) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(() => resolve(fallback), ms)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Runs a helper (taskkill, netstat, PowerShell) with the cleaned env and its own deadline: resolves
 * with its exit status and output, or status null when it could not start or did not finish in
 * `deadlineMs`, in which case it is killed and let go.
 */
export function runBounded(command, args, { env, deadlineMs = 10_000 }) {
  return new Promise((resolve) => {
    const child = gateSpawn(command, args, { env, stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => (stdout += d));
    const timer = setTimeout(() => {
      child.kill();
      abandon(child);
      resolve({ status: null, stdout });
    }, deadlineMs);
    child.once("error", () => {
      clearTimeout(timer);
      resolve({ status: null, stdout });
    });
    child.once("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout });
    });
  });
}

/** PowerShell running `script`, passed encoded so no quoting can change it. */
const powershell = (script) => [
  "powershell",
  [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ],
];

/**
 * taskkill /F on one PID (no /T: its children are found by ProcessTree, not by PID alone).
 * @type {(pid: number) => [string, string[]]}
 */
const TASKKILL = (pid) => ["taskkill", ["/PID", String(pid), "/F"]];

/**
 * @typedef {{ pid: number, ppid: number, created: number }} ProcessRow  created: ms since epoch
 * @typedef {{ at: number, rows: ProcessRow[] }} Snapshot  at: when the listing finished
 * @typedef {{ pid: number, created: number, root: boolean, exact: boolean,
 *   goneAt: number | null }} Tracked
 */

/**
 * The gate's process trees, by PID and creation time. A process is a descendant when its parent PID
 * is a tracked process's and it was created after that process and before it was seen gone, so a
 * recycled PID (a later process with the same number) is never matched. Never by name, command line
 * or port.
 */
export class ProcessTree {
  /** Every tracked process by PID (a PID can have had several tracked lives). @type {Map<number, Tracked[]>} */
  #byPid = new Map();
  /** @type {Set<Tracked>} */
  #live = new Set();

  #add(entry) {
    const lives = this.#byPid.get(entry.pid) ?? [];
    lives.push(entry);
    this.#byPid.set(entry.pid, lives);
    this.#live.add(entry);
    return entry;
  }

  /** A process the gate started; created no earlier than `notBefore` until a listing says when. */
  addRoot(pid, notBefore) {
    return this.#add({ pid, created: notBefore, root: true, exact: false, goneAt: null });
  }

  gone(entry, at) {
    entry.goneAt ??= at;
    this.#live.delete(entry);
  }

  /** Applies a listing: marks what is gone, then adds every new descendant. @param {Snapshot} snap */
  update({ at, rows }) {
    const byPid = new Map(rows.map((r) => [r.pid, r]));
    for (const e of [...this.#live]) {
      const row = byPid.get(e.pid);
      if (row && !e.exact && row.created >= e.created) {
        e.created = row.created;
        e.exact = true;
      } else if (!row || row.created !== e.created) {
        // Gone by now, and before a later process took its PID.
        this.gone(e, row ? Math.min(at, row.created) : at);
      }
    }
    const tracked = (r) => this.#byPid.get(r.pid)?.some((e) => e.created === r.created) ?? false;
    const parentOf = (r) =>
      this.#byPid
        .get(r.ppid)
        ?.some((e) => r.created >= e.created && (e.goneAt === null || r.created <= e.goneAt)) ??
      false;
    for (let added = true; added;) {
      added = false;
      for (const r of rows) {
        if (r.pid === r.ppid || tracked(r) || !parentOf(r)) continue;
        this.#add({ pid: r.pid, created: r.created, root: false, exact: true, goneAt: null });
        added = true;
      }
    }
  }

  /** Tracked processes not yet seen gone. */
  live() {
    return [...this.#live];
  }
}

/** Parses one watcher line: `S <ms> <pid>,<ppid>,<created ms>;...`. @returns {Snapshot | null} */
export function parseSnapshot(line) {
  const m = /^S (\d+) ?(.*)$/.exec(line.trim());
  if (!m) return null;
  const rows = m[2]
    .split(";")
    .filter(Boolean)
    .map((r) => r.split(",").map(Number))
    .filter((r) => r.length === 3 && r.every(Number.isFinite))
    .map(([pid, ppid, created]) => ({ pid, ppid, created }));
  return { at: Number(m[1]), rows };
}

/**
 * One PowerShell process that lists every process (PID, parent PID, creation time) every
 * `intervalMs` and exits when the gate does. `next(ms)` resolves with the next listing, or null.
 */
export function startWatcher(env, { intervalMs = 1000 } = {}) {
  const [command, args] = powershell(`$ProgressPreference = 'SilentlyContinue'
while ($true) {
  $rows = foreach ($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate) {
    if ($p.CreationDate) {
      '{0},{1},{2}' -f $p.ProcessId, $p.ParentProcessId, ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds()
    }
  }
  [Console]::Out.WriteLine('S ' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ' ' + ($rows -join ';'))
  [Console]::Out.Flush()
  if (-not (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue)) { exit }
  Start-Sleep -Milliseconds ${intervalMs}
}`);
  const child = gateSpawn(command, args, { env, stdio: ["ignore", "pipe", "ignore"] });
  const listeners = new Set();
  let waiters = [];
  let buffer = "";
  let stopped = false;
  const emit = (snap) => {
    for (const fn of listeners) fn(snap);
    const ready = waiters;
    waiters = [];
    for (const fn of ready) fn(snap);
  };
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => {
    buffer += d;
    for (let i; (i = buffer.indexOf("\n")) >= 0;) {
      const snap = parseSnapshot(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      if (snap) emit(snap);
    }
  });
  const died = () => {
    if (!stopped) for (const fn of deaths) fn();
    stopped = true;
    emit(null);
  };
  const deaths = new Set();
  child.once("error", died);
  child.once("exit", died);
  return {
    onSnapshot: (fn) => listeners.add(fn),
    onDeath: (fn) => deaths.add(fn),
    next(ms) {
      if (stopped) return Promise.resolve(null);
      return within(new Promise((resolve) => waiters.push(resolve)), ms, null);
    },
    stop() {
      stopped = true;
      child.kill();
      abandon(child);
    },
  };
}

/**
 * Kills each tracked process that still has its PID and creation time, holding a handle from the
 * check to the kill so the PID cannot be reused in between.
 * @param {Tracked[]} entries
 */
async function killTracked(entries, env, deadlineMs) {
  if (!entries.length) return true;
  const list = entries.flatMap((e) => [e.pid, e.created]).join(",");
  const [command, args] = powershell(`$ErrorActionPreference = 'SilentlyContinue'
$l = @(${list})
for ($i = 0; $i -lt $l.Count; $i += 2) {
  $p = Get-Process -Id $l[$i]
  if ($p) {
    $null = $p.Handle
    $created = ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds()
    if ([Math]::Abs($created - $l[$i + 1]) -le 1) { $p.Kill() }
  }
}`);
  return (await runBounded(command, args, { env, deadlineMs })).status === 0;
}

/**
 * The processes the gate started (roots, by PID while they run) and, on Windows, every descendant
 * a watcher sees (by PID and creation time). Kills only these, never anything found by name,
 * command line or port. Every process it starts, taskkill included, gets the cleaned `env`.
 */
export class Processes {
  /** @type {Set<import("node:child_process").ChildProcess>} */
  #roots = new Set();
  #abandoned = new Set();
  #tree = new ProcessTree();
  #env;
  #kill;
  #killTracked;
  #watch;
  #watcher = null;
  /** Why descendants may be untracked, or null. */
  trackingError = null;

  /**
   * @param {{ env: Record<string, string>,
   *   kill?: ((pid: number) => Promise<boolean>) | null,
   *   killCommand?: ((pid: number) => [string, string[]]) | null,
   *   killDeadlineMs?: number,
   *   watch?: ((env: Record<string, string>) => ReturnType<typeof startWatcher>) | null,
   *   killTracked?: (entries: Tracked[], env: Record<string, string>, ms: number) => Promise<boolean>,
   * }} options
   */
  constructor({
    env,
    kill = null,
    killCommand = isWindows ? TASKKILL : null,
    killDeadlineMs = 10_000,
    watch = isWindows ? startWatcher : null,
    killTracked: killDescendants = killTracked,
  }) {
    assertGateEnv(env);
    this.#env = env;
    this.#watch = watch;
    this.#killTracked = killDescendants;
    this.#kill =
      kill ??
      (async (pid) => {
        if (!killCommand) {
          try {
            process.kill(pid, "SIGKILL");
            return true;
          } catch {
            return false;
          }
        }
        const [command, args] = killCommand(pid);
        return (await runBounded(command, args, { env, deadlineMs: killDeadlineMs })).status === 0;
      });
  }

  #startWatcher() {
    try {
      const watcher = this.#watch(this.#env);
      watcher.onSnapshot((snap) => snap && this.#tree.update(snap));
      watcher.onDeath(() => {
        this.trackingError ??= "the process watcher stopped; descendants may be untracked";
      });
      this.#watcher = watcher;
    } catch (e) {
      this.trackingError = `could not start the process watcher: ${e.message}`;
    }
  }

  #stopWatcher() {
    this.#watcher?.stop();
    this.#watcher = null;
  }

  spawn(command, args, opts = {}) {
    if (this.#watch && !this.#watcher) this.#startWatcher();
    const notBefore = Date.now() - 100;
    const child = gateSpawn(command, args, { env: this.#env, ...opts });
    if (child.pid) {
      this.#roots.add(child);
      const entry = this.#tree.addRoot(child.pid, notBefore);
      child.once("exit", () => this.#tree.gone(entry, Date.now()));
    }
    child.once("exit", () => this.#roots.delete(child));
    return child;
  }

  /** @returns {number[]} */
  pids() {
    return [...this.#roots].map((c) => /** @type {number} */ (c.pid));
  }

  /** Kills one root the gate started (taskkill /F with its own deadline); true when it worked. */
  async kill(child) {
    return running(child) ? await this.#kill(child.pid) : true;
  }

  /** Lets the gate exit past every root still running, without killing anything. */
  abandonAll() {
    for (const child of [...this.#roots].filter(running)) {
      this.#abandoned.add(child);
      abandon(child);
    }
    this.#stopWatcher();
  }

  /**
   * Kills every root and tracked descendant still running, within `graceMs`; returns the PIDs still
   * there. A root that will not die is let go (unref), so the gate can still exit.
   */
  async killAll(graceMs = 15_000) {
    const deadline = Date.now() + graceMs;
    const left = () => Math.max(0, deadline - Date.now());
    const roots = [...this.#roots].filter((c) => running(c) && !this.#abandoned.has(c));
    await Promise.all(roots.map((c) => within(this.kill(c), left(), false)));
    const watcher = this.#watcher;
    while (watcher && left() > 0) {
      const snap = await watcher.next(left());
      if (!snap) break;
      const live = this.#tree.live().filter((e) => !e.root);
      if (!live.length && !roots.some(running)) break;
      await within(this.#killTracked(live, this.#env, left()), left(), false);
    }
    await Promise.all(roots.map((c) => waitExit(c, left())));
    this.#stopWatcher();
    for (const child of roots.filter(running)) {
      this.#abandoned.add(child);
      abandon(child);
    }
    const stuck = [...this.#abandoned].filter(running).map((c) => c.pid);
    const descendants = this.#tree
      .live()
      .filter((e) => !e.root)
      .map((e) => e.pid);
    return [...new Set([...stuck, ...descendants])];
  }
}

function waitExit(child, ms) {
  if (!running(child)) return Promise.resolve(true);
  return within(new Promise((resolve) => child.once("exit", () => resolve(true))), ms, false);
}

/**
 * Runs `command` in a shell with its output in `logFile`. On timeout it kills every tracked process
 * and waits up to `graceMs`; if one is still there it lets it go and returns `killFailed` instead of
 * waiting for it.
 */
export function runStep(procs, command, { cwd, env, logFile, timeoutMs, graceMs = 30_000 }) {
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
    });
    let timedOut = false;
    const failed = (pids) => {
      abandon(child);
      finish({ exitCode: 124, killFailed: pids.join(", ") });
    };
    timer = setTimeout(() => {
      timedOut = true;
      timer = setTimeout(() => failed([child.pid]), graceMs);
      procs.killAll(graceMs).then((left) => left.length && failed(left));
    }, timeoutMs);
    child.on("error", () => finish({ exitCode: 127 }));
    child.on("exit", (code) => finish({ exitCode: timedOut ? 124 : (code ?? 1) }));
  });
}

/** The ports the e2e servers use (e2e/servers.ts); none may be held after the gate's teardown. */
export const E2E_PORTS = [3100, 3101, 3102];

/** The listening TCP sockets on `ports` in `netstat -ano` output, with the PID that holds each. */
export function parseListeners(text, ports) {
  const found = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*TCP\s+(\S+):(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i.exec(line);
    if (!m) continue;
    const port = Number(m[2]);
    const pid = Number(m[3]);
    if (ports.includes(port) && !found.some((f) => f.port === port && f.pid === pid)) {
      found.push({ port, pid });
    }
  }
  return found;
}

/** Who listens on `ports`, from netstat; throws when netstat does not answer. Kills nothing. */
export async function portHolders(ports, env) {
  const r = await runBounded("netstat", ["-ano", "-p", "TCP"], { env, deadlineMs: 15_000 });
  const r6 = await runBounded("netstat", ["-ano", "-p", "TCPv6"], { env, deadlineMs: 15_000 });
  if (r.status !== 0 || r6.status !== 0) throw new Error("netstat did not list the open ports");
  return parseListeners(`${r.stdout}\n${r6.stdout}`, ports);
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

/** False only when a connection to PG_HOST:port is refused; open or unknown is true. */
export function portOpen(port, ms = 2000) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: PG_HOST });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(ms, () => done(true));
    socket.once("connect", () => done(true));
    socket.once("error", (e) => done(e.code !== "ECONNREFUSED"));
  });
}

/**
 * A cluster in `dir`\data, run with the installed binaries only (never a PostgreSQL service or its
 * data). `pgCtl(args)` and `initdb(args)` return the exit status, null when they could not run.
 * `guard()` throws when `dir` is not the gate's own folder; it runs before any stop or remove. Once
 * a start is attempted, stop() must run, whether the start worked or not.
 */
export class ThrowawayPostgres {
  constructor({ dir, logFile, pgCtl, initdb, freePort: probe = freePort, guard = () => {} }) {
    Object.assign(this, { dir, logFile, pgCtl, initdb, probe, guard });
    this.data = path.join(dir, "data");
    this.port = null;
    this.live = false;
  }

  get #pidFile() {
    return path.join(this.data, "postmaster.pid");
  }

  /**
   * Proof the cluster is down: pg_ctl status says not running (3), or there is no postmaster.pid
   * and nothing accepts connections on its port. Anything else, a status that could not run
   * included, is not proof.
   */
  async #down() {
    const status = this.pgCtl(["status", "-D", this.data]);
    if (status === 3) return true;
    if (status === 0 || fs.existsSync(this.#pidFile) || this.port === null) return false;
    return !(await portOpen(this.port));
  }

  async #stop() {
    const status = this.pgCtl(["stop", "-D", this.data, "-m", "fast", "-w", "-t", "60"]);
    if (await this.#down()) return null;
    return `pg_ctl stop -D ${this.data} exited ${status ?? "without running"}; the cluster may still be running`;
  }

  /** Stops a cluster an earlier gate left running in `dir`, then removes `dir`. */
  async reset() {
    this.guard();
    if (fs.existsSync(this.#pidFile)) {
      const port = Number(fs.readFileSync(this.#pidFile, "utf8").split(/\r?\n/)[3]);
      if (this.port === null && Number.isInteger(port) && port > 0) this.port = port;
      if (!(await this.#down())) {
        const error = await this.#stop();
        if (error) throw new Error(error);
      }
    }
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    this.port = null;
  }

  /** A fresh cluster; returns its URL. */
  async start() {
    await this.reset();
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
    this.port = await this.probe();
    this.live = true;
    const status = this.pgCtl(pgStartArgs(this.data, this.port, this.logFile));
    if (status !== 0) throw new Error(`pg_ctl start exited ${status}`);
    return pgUrl(this.port);
  }

  /** Stops the cluster if a start was attempted; returns an error message unless it is proven down. */
  async stop() {
    if (!this.live) return null;
    try {
      this.guard();
    } catch (e) {
      return e.message;
    }
    const error = await this.#stop();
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
