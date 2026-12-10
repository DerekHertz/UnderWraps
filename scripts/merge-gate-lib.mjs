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
const CHECKOUT = uses("actions/checkout", {}, true);
/** CI's base ref for a pull request; the gate supplies origin's default branch (resolveBase). */
const BASE_REF = "origin/${{ github.base_ref }}";
const SETUP = uses("./.github/actions/setup");
const RUNNER = "ubuntu-latest";

/**
 * @typedef {{ step: Record<string, unknown>, gate: string, pinWith?: boolean }} PinnedStep
 * @typedef {{ job: string, if: string, pushOnly?: boolean, runsOn?: string, early?: boolean,
 *   timeoutMs?: number, services?: Record<string, unknown>, env?: Record<string, string>,
 *   steps?: PinnedStep[] }} PinnedJob
 */

/**
 * Every job in .github/workflows/ci.yml, in file order. A required job pins its `if`, runner,
 * services (image, env, ports and options), env and every step (checkout with its inputs);
 * a push-only job pins only its `if`.
 * Anything else in the file is drift. `early` jobs are the cheap static checks the gate runs
 * before the others; `timeoutMs` is the gate's deadline for each of a job's steps (default 40 min).
 */
/** @type {PinnedJob[]} */
export const CI_PIN = [
  {
    job: "lint",
    if: DRAFTS,
    runsOn: RUNNER,
    early: true,
    steps: [
      CHECKOUT,
      SETUP,
      run("pnpm check:agent-rules"),
      run("pnpm lint"),
      run("pnpm format:check"),
    ],
  },
  {
    job: "typecheck",
    if: DRAFTS,
    runsOn: RUNNER,
    early: true,
    steps: [CHECKOUT, SETUP, run("pnpm typecheck")],
  },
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
    job: "migrations",
    if: `github.event_name == 'pull_request' && ${DRAFTS}`,
    runsOn: RUNNER,
    early: true,
    // CI gives the job 5 minutes; it reads only git.
    timeoutMs: 5 * 60_000,
    steps: [
      uses("actions/checkout", { with: { "fetch-depth": 0 } }, true),
      SETUP,
      run("pnpm check:migrations", "run", { env: { MIGRATIONS_BASE_REF: BASE_REF } }),
    ],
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
 * @typedef {{ id: string, job: string, command: string, dbEnv: string[], baseEnv: string[],
 *   timeoutMs: number | null }} PlanStep
 *   dbEnv: variables set to the throwaway cluster's URL; baseEnv: variables set to the base commit
 */

/**
 * The gate's steps, from the pins: the install, then each required job's `run` and `browsers`
 * steps, the `early` jobs first, each group in file order. A step-level env is allowed only for
 * CI's base ref, which the gate supplies (baseEnv). Throws when the install or any required job has
 * no step, or a step needs an env the gate cannot give, so the gate never passes on less than CI runs.
 * @param {PinnedJob[]} [pin]
 * @param {PinnedStep[]} [setupPin]
 * @returns {PlanStep[]}
 */
export function gatePlan(pin = CI_PIN, setupPin = SETUP_PIN) {
  const steps = setupPin
    .filter((s) => s.gate === "install")
    .map((s) => planStep("install", "setup", s.step.run));
  const required = pin.filter((j) => !j.pushOnly);
  for (const job of [...required.filter((j) => j.early), ...required.filter((j) => !j.early)]) {
    const dbEnv = Object.hasOwn(job.services ?? {}, "postgres") ? Object.keys(job.env ?? {}) : [];
    const timeoutMs = job.timeoutMs ?? null;
    for (const s of job.steps ?? []) {
      if (s.gate === "run") {
        const env = /** @type {Record<string, string>} */ (s.step.env ?? {});
        const other = Object.keys(env).filter((name) => env[name] !== BASE_REF);
        if (other.length)
          throw new Error(`the gate cannot supply ${other.join(", ")} for ${job.job}`);
        steps.push({
          ...planStep(s.step.run.replace(/^pnpm /, ""), job.job, s.step.run, timeoutMs),
          dbEnv,
          baseEnv: Object.keys(env),
        });
      } else if (s.gate === "browsers") {
        steps.push(planStep("browsers", job.job, BROWSERS, timeoutMs));
      }
    }
  }
  const missing = ["setup", ...pin.filter((j) => !j.pushOnly).map((j) => j.job)].filter(
    (job) => !steps.some((s) => s.job === job && s.id !== "browsers"),
  );
  if (missing.length) throw new Error(`the gate plan has no step for ${missing.join(", ")}`);
  return steps;
}

/** @returns {PlanStep} */
const planStep = (id, job, command, timeoutMs = null) => ({
  id,
  job,
  command,
  dbEnv: [],
  baseEnv: [],
  timeoutMs,
});

/**
 * The variables the gate adds for `step`: the throwaway cluster's URL for its dbEnv, the base
 * commit for its baseEnv. Throws when the step needs one that is not given.
 * @param {PlanStep} step
 * @param {{ baseRef?: string | null, dbUrl?: string | null }} given
 * @returns {Record<string, string>}
 */
export function stepVars(step, { baseRef = null, dbUrl = null }) {
  if (step.baseEnv.length && !baseRef) throw new Error(`${step.id} needs the base ref`);
  if (step.dbEnv.length && !dbUrl) throw new Error(`${step.id} needs the throwaway cluster`);
  return Object.fromEntries([
    ...step.dbEnv.map((name) => [name, /** @type {string} */ (dbUrl)]),
    ...step.baseEnv.map((name) => [name, /** @type {string} */ (baseRef)]),
  ]);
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
 * empty `noHooks` folder, the shared caches on F: from `base` or `machine` (the saved user env), and
 * no NODE_V8_COVERAGE.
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
    // Node copies the parent's NODE_V8_COVERAGE into every child unless the env names it.
    NODE_V8_COVERAGE: undefined,
    CI: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    FORCE_COLOR: "0",
    GIT_TERMINAL_PROMPT: "0",
    // A replace ref (refs/replace/*) could change the commit, tree or merge base git reports.
    GIT_NO_REPLACE_OBJECTS: "1",
    TEMP: tmpDir,
    TMP: tmpDir,
    TMPDIR: tmpDir,
  });
}

// ---------------------------------------------------------------- work root

export const GATE_BASE = "F:\\gate\\UnderWraps";

/** A Windows path's segments, normalized and case-folded: `F:\a\..\B\` is ["f:", "b"]. */
const segments = (p) => lower(p).split("\\").filter(Boolean);

/** True when `p` is `base` or (unless `strict`) a path inside it, compared segment by segment. */
function inPath(p, base, { strict = false } = {}) {
  const [inner, outer] = [segments(p), segments(base)];
  if (inner.length < outer.length || (strict && inner.length === outer.length)) return false;
  return outer.every((s, i) => inner[i] === s);
}

const under = (p, base) => inPath(p, base, { strict: true });

/** The work root, normalized, when it is `base` (F:\gate\UnderWraps) or inside it; else a Refusal. */
export function checkWorkRoot(dir, base = GATE_BASE) {
  const refuse = () =>
    new Refusal(
      `work root must be a folder under ${base}\\ or ${base} itself, not ${dir || "(empty)"}`,
    );
  if (typeof dir !== "string" || !/^[A-Za-z]:[\\/]/.test(dir)) throw refuse();
  const resolved = path.win32.normalize(dir).replace(/\\+$/, "");
  if (!inPath(resolved, base)) throw refuse();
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
      if (!inPath(p, base) && !inPath(base, p)) throw new Refusal(`${p} does not exist`);
      fs.mkdirSync(p);
      stat = fs.lstatSync(p);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Refusal(`work root path ${p} is a junction, link or file, not a folder`);
    }
  }
  const real = fs.realpathSync.native(resolved);
  if (lower(real) !== lower(resolved) || !inPath(real, base)) {
    throw new Refusal(`work root ${resolved} resolves to ${real}`);
  }
  return real;
}

/** The folders under the work root the gate stops, kills in or removes. */
export const OWNED = ["checkout", "pg", path.join("pg", "data"), "tmp", "logs", "no-hooks"];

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

/**
 * The folder git uses as core.hooksPath must be a real folder that resolves to itself (no junction
 * or link anywhere on its path) and is empty. With `create` a missing one is made; without, a
 * missing one is fine (git finds no hooks). Anything in it is refused, not deleted: the gate never
 * put it there, so someone should look.
 */
export function checkNoHooks(dir, { create = false } = {}) {
  let stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) {
    if (!create) return;
    fs.mkdirSync(dir);
    stat = fs.lstatSync(dir);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Refusal(`${dir} (git's hooks folder) is a junction, link or file, not a folder`);
  }
  const real = fs.realpathSync.native(dir);
  if (!samePath(real, dir)) throw new Refusal(`${dir} (git's hooks folder) resolves to ${real}`);
  const entries = fs.readdirSync(dir);
  if (entries.length) {
    throw new Refusal(
      `${dir} must be empty (it is git's hooks folder) but has ${entries.slice(0, 3).join(", ")}; remove them yourself`,
    );
  }
}

/** The core.hooksPath that `env` gives git (gateEnv's GIT_CONFIG_*), or null. */
function hooksPath(env) {
  return env?.GIT_CONFIG_KEY_0 === "core.hooksPath" ? (env.GIT_CONFIG_VALUE_0 ?? null) : null;
}

// ---------------------------------------------------------------- git

/** Each git call's deadline; a fetch or a checkout gets the longer one. */
export const GIT_DEADLINE_MS = 2 * 60_000;
const GIT_LONG_DEADLINE_MS = 10 * 60_000;

/**
 * Runs git in `cwd` with `env`; throws a Refusal on failure unless `allowFail`. Before each call the
 * env's hooks folder must pass checkNoHooks. A call that does not finish within its deadline is
 * killed with what it started, and throws "did not finish within Ns" even with `allowFail`.
 * `command` replaces "git" (tests).
 */
export function gitRunner(cwd, env, { deadlineMs = GIT_DEADLINE_MS, command = ["git"] } = {}) {
  return (args, { allowFail = false, long = false } = {}) => {
    const hooks = hooksPath(env);
    if (hooks) checkNoHooks(hooks);
    const ms = long ? Math.max(deadlineMs, GIT_LONG_DEADLINE_MS) : deadlineMs;
    const [exe, ...lead] = command;
    const started = Date.now();
    const r = gateSpawnSync(exe, [...lead, ...args], {
      cwd,
      env,
      encoding: "utf8",
      timeout: ms,
      // Its own process group off Windows, so the whole group can be killed.
      detached: !isWindows,
    });
    if (/** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code === "ETIMEDOUT") {
      killStarted(r.pid, started, env);
      throw new Error(`git ${args.join(" ")} did not finish within ${Math.round(ms / 1000)}s`);
    }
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

/** Fetches `sha` (and its history) from origin unless it is already a local commit. */
function ensureCommit(sha, git) {
  const present = () => git(["cat-file", "-e", `${sha}^{commit}`], { allowFail: true }) !== null;
  if (!present()) {
    git(["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", sha], { long: true });
    if (!present()) throw new Refusal(`fetched ${sha} from origin but it is not a commit`);
  }
  return sha;
}

/** The branch pull requests merge into: CI's github.base_ref. */
export const BASE_BRANCH = "main";

/**
 * What CI's origin/<base_ref> is for check:migrations: origin's `branch` as it is now, as a full
 * SHA present locally with its history (so the merge base is there). Asks origin with ls-remote
 * and fetches only that SHA, like resolveCommit: no local branch, stale origin/main or FETCH_HEAD
 * decides it, and no ref is written. Refuses a shallow clone, which may lack the merge base.
 */
export function resolveBase(git, branch = BASE_BRANCH) {
  if (git(["rev-parse", "--is-shallow-repository"]) === "true") {
    throw new Refusal(
      "the gate's clone is shallow; check:migrations needs the merge base's history",
    );
  }
  const sha = remoteSha(git, `refs/heads/${branch}`);
  if (!sha) throw new Refusal(`origin has no branch ${branch}`);
  return ensureCommit(sha, git);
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
  return ensureCommit(sha, git);
}

/** Throws unless the worktree at `wt` has `sha` checked out; returns its HEAD. */
export function checkHead(wt, sha, git) {
  const head = git(["-C", wt, "rev-parse", "HEAD"], { allowFail: true });
  if (head !== sha) throw new Error(`${wt} is at ${head ?? "no commit"}, not ${sha}`);
  return head;
}

/**
 * A detached worktree of `sha` at `paths.wt` with git hooks off (an empty, real `paths.noHooks`
 * folder), marked as the gate's by
 * `paths.marker`, and verified to be at `sha`.
 */
export function addCheckout(paths, sha, git) {
  checkNoHooks(paths.noHooks, { create: true });
  fs.writeFileSync(paths.marker, JSON.stringify({ path: paths.wt, sha }) + "\n");
  git(
    [
      "-c",
      `core.hooksPath=${paths.noHooks}`,
      "worktree",
      "add",
      "--quiet",
      "--detach",
      paths.wt,
      sha,
    ],
    { long: true },
  );
  checkHead(paths.wt, sha, git);
}

const sameResolved = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * A Refusal unless `target` (inside the checkout `wt`) can be deleted without following a link:
 * `wt`, every folder below it down to `target`, and `target` itself are no junction or link, and
 * the real path of `target`'s parent is inside `wt`, compared by path segment. A missing folder
 * ends the walk; there is nothing under it to delete.
 */
function checkDeletable(target, wt) {
  const refuse = (why) =>
    new Refusal(
      `refusing to delete ${target}: ${why}; the gate deletes nothing through it and leaves ${wt} for you to remove`,
    );
  if (!under(target, wt)) throw refuse(`it is not inside ${wt}`);
  const names = path.relative(wt, target).split(/[\\/]/).filter(Boolean);
  let p = wt;
  for (let i = 0; i <= names.length; i++) {
    if (i > 0) p = path.join(p, names[i - 1]);
    const stat = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isSymbolicLink()) throw refuse(`${p} is a junction or link`);
    if (i < names.length && !stat.isDirectory()) throw refuse(`${p} is not a folder`);
  }
  const parent = path.dirname(target);
  const real = fs.realpathSync.native(parent);
  if (!inPath(real, wt)) throw refuse(`${parent} resolves to ${real}, outside ${wt}`);
}

/** Runs `op`, retrying a Windows sharing or pending-delete error a few times. */
function retried(op) {
  for (let i = 0; ; i++) {
    try {
      return op();
    } catch (e) {
      if (i >= 5 || !["EBUSY", "ENOTEMPTY", "EPERM"].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
}

/**
 * Deletes `target` without ever following a link: a junction or link is removed as the link itself
 * and never entered; a failure to remove one is a Refusal naming it, with nothing recursive after.
 */
function removeTree(target, wt, fsi) {
  const removeLink = (p) => {
    try {
      try {
        fsi.rmdirSync(p);
      } catch (e) {
        if (e.code !== "ENOTDIR") throw e;
        fsi.unlinkSync(p);
      }
    } catch (e) {
      throw new Refusal(
        `refusing to delete ${target}: could not remove the link ${p} (${e.code}); the gate deletes nothing through it and leaves ${wt} for you to remove`,
      );
    }
  };
  const walk = (dir) => {
    for (const entry of fsi.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      const kind =
        entry.isSymbolicLink() || entry.isDirectory() || entry.isFile() ? entry : fsi.lstatSync(p);
      if (kind.isSymbolicLink()) removeLink(p);
      else if (kind.isDirectory()) walk(p);
      else retried(() => fsi.unlinkSync(p));
    }
    retried(() => fsi.rmdirSync(dir));
  };
  const stat = fsi.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isSymbolicLink()) removeLink(target);
  else if (stat.isDirectory()) walk(target);
  else retried(() => fsi.unlinkSync(target));
}

/**
 * Removes the gate's worktree with `git worktree remove`, after deleting its ignored build output
 * (so git never walks pnpm's junctions). Refuses a folder without the gate's marker, one git does
 * not list as a worktree, one with changes or untracked files, and one where an ignored path is or
 * passes through a junction or link (then nothing is deleted). Never prunes other worktrees.
 */
export function removeCheckout(paths, git, fsi = fs) {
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
  const targets = ignored
    .split("\0")
    .filter(Boolean)
    .map((entry) => path.resolve(paths.wt, entry));
  for (const target of targets) checkDeletable(target, paths.wt);
  for (const target of targets) {
    checkDeletable(target, paths.wt);
    removeTree(target, paths.wt, fsi);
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
 * Runs a helper (taskkill, netstat, PowerShell, pg_ctl) with the cleaned env and its own deadline:
 * resolves with its exit status and output, or status null when it could not start or did not
 * finish in `deadlineMs` (then `timedOut`), in which case it is killed and let go. `stdio` replaces
 * the default (stdout piped and returned).
 */
export function runBounded(
  command,
  args,
  { env, deadlineMs = 10_000, stdio = ["ignore", "pipe", "ignore"] },
) {
  return new Promise((resolve) => {
    const child = gateSpawn(command, args, { env, stdio });
    let stdout = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (d) => (stdout += d));
    const timer = setTimeout(() => {
      child.kill();
      abandon(child);
      resolve({ status: null, stdout, timedOut: true });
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

/** PowerShell that writes one listing line of every process (see parseSnapshot). */
const LIST_PROCESSES = `$rows = foreach ($p in Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate) {
    if ($p.CreationDate) {
      '{0},{1},{2}' -f $p.ProcessId, $p.ParentProcessId, ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds()
    }
  }
  [Console]::Out.WriteLine('S ' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ' ' + ($rows -join ';'))`;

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
  ${LIST_PROCESSES}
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
  const [command, args] = killTrackedCommand(entries);
  return (await runBounded(command, args, { env, deadlineMs })).status === 0;
}

/** @param {Tracked[]} entries */
function killTrackedCommand(entries) {
  const list = entries.flatMap((e) => [e.pid, e.created]).join(",");
  return powershell(`$ErrorActionPreference = 'SilentlyContinue'
$l = @(${list})
for ($i = 0; $i -lt $l.Count; $i += 2) {
  $p = Get-Process -Id $l[$i]
  if ($p) {
    $null = $p.Handle
    $created = ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds()
    if ([Math]::Abs($created - $l[$i + 1]) -le 1) { $p.Kill() }
  }
}`);
}

/**
 * After a synchronous call timed out and its process `pid` (started at `started`) was killed: kills
 * what it started before it died, found by parent PID and creation time as ProcessTree does. Off
 * Windows it kills the call's process group. Best effort, each helper with its own deadline.
 */
function killStarted(pid, started, env) {
  if (!pid) return;
  if (!isWindows) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {}
    return;
  }
  const tree = new ProcessTree();
  tree.gone(tree.addRoot(pid, started - 100), Date.now());
  const [list, listArgs] = powershell(LIST_PROCESSES);
  const r = gateSpawnSync(list, listArgs, { env, encoding: "utf8", timeout: 15_000 });
  const snap = parseSnapshot(r.stdout ?? "");
  if (!snap) return;
  tree.update(snap);
  const live = tree.live();
  if (!live.length) return;
  const [kill, killArgs] = killTrackedCommand(live);
  gateSpawnSync(kill, killArgs, { env, stdio: "ignore", timeout: 15_000 });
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
 * Runs `command` in a shell with its output in `logFile`, then kills every tracked process still
 * there (killAll) and only then returns, so a descendant that survived is part of the step's result
 * (`killFailed`). On timeout the exit code is 124. killAll is bounded by `graceMs`; if it has not
 * reported shortly after that, the step returns `killFailed` with the root's PID instead of waiting.
 */
export function runStep(procs, command, { cwd, env, logFile, timeoutMs, graceMs = 30_000 }) {
  return new Promise((resolve) => {
    const hooks = hooksPath(env);
    if (hooks) checkNoHooks(hooks);
    const started = Date.now();
    const fd = fs.openSync(logFile, "w");
    fs.writeSync(fd, `$ ${command}\n# cwd ${cwd}\n`);
    let timer = null;
    let backstop = null;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(backstop);
      fs.closeSync(fd);
      resolve({ ...result, ms: Date.now() - started });
    };
    const child = procs.spawn(command, [], {
      cwd,
      env,
      shell: true,
      stdio: ["ignore", fd, fd],
    });
    let ending = false;
    /** Kills what is left, then finishes with `exitCode` and whatever survived. */
    const end = (exitCode) => {
      if (ending) return;
      ending = true;
      clearTimeout(timer);
      backstop = setTimeout(() => {
        abandon(child);
        finish({ exitCode, killFailed: String(child.pid ?? "unknown") });
      }, graceMs + 5_000);
      procs.killAll(graceMs).then(
        (left) => finish(left.length ? { exitCode, killFailed: left.join(", ") } : { exitCode }),
        (e) => finish({ exitCode, killFailed: `kill failed: ${e.message}` }),
      );
    };
    timer = setTimeout(() => end(124), timeoutMs);
    child.on("error", () => end(127));
    child.on("exit", (code) => end(code ?? 1));
  });
}

/** The ports the e2e servers use (e2e/servers.ts); none may be held after the gate's teardown. */
export const E2E_PORTS = [3100, 3101, 3102, 3103];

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
  String(PG_WAIT_SECONDS),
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
 * A Postgres tool (pg_ctl or initdb: `command` and any leading arguments) run with `env`, its own
 * deadline and its output appended to `log.path`. Resolves with the exit status, null when it could
 * not run, or "timeout" when it did not finish by `deadlineMs` (it is then killed and let go). Never
 * blocks the event loop.
 * @param {string[]} command
 * @param {Record<string, string | undefined>} env
 * @param {{ path: string }} log
 * @returns {(args: string[], opts: { deadlineMs: number }) => Promise<number | null | "timeout">}
 */
export function pgTool(command, env, log) {
  return async (args, { deadlineMs }) => {
    let fd = null;
    try {
      fd = fs.openSync(log.path, "a");
      const [exe, ...lead] = command;
      const r = await runBounded(exe, [...lead, ...args], {
        env,
        deadlineMs,
        stdio: ["ignore", fd, fd],
      });
      return r.timedOut ? "timeout" : r.status;
    } catch {
      return null;
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
  };
}

/**
 * The executable path and creation time (ms since epoch) of the live process `pid`, from
 * Win32_Process, or null when the listing says there is none. Throws when the listing failed, did
 * not finish or gave no creation time: that is not "not running". Reads only; signals nothing.
 * An executable Windows will not show (another user's process) comes back as "".
 * @returns {Promise<{ exe: string, created: number } | null>}
 */
export async function processInfo(pid, env, deadlineMs = 15_000) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const [command, args] = powershell(`$ErrorActionPreference = 'Stop'
$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}"
if (-not $p) { [Console]::Out.WriteLine('NONE') }
elseif (-not $p.CreationDate) { [Console]::Out.WriteLine('NO-START-TIME') }
else {
  [Console]::Out.WriteLine('P|' + ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds().ToString() + '|' + $p.ExecutablePath)
}`);
  const r = await runBounded(command, args, { env, deadlineMs });
  const out = r.stdout.trim();
  const m = /^P\|(\d+)\|(.*)$/m.exec(out);
  if (r.status === 0 && out === "NONE") return null;
  if (r.status === 0 && m) return { exe: m[2].trim(), created: Number(m[1]) };
  const why = r.timedOut
    ? `did not finish within ${Math.round(deadlineMs / 1000)}s`
    : r.status === null
      ? "PowerShell could not run"
      : r.status === 0
        ? `it gave ${out.slice(0, 40) || "nothing"}`
        : `PowerShell exited ${r.status}`;
  throw new Error(`could not look up pid ${pid}: ${why}`);
}

/** How far a postmaster's creation time may be from postmaster.pid's start time (whole seconds). */
const START_TOLERANCE_MS = 3_000;

/** Each pg_ctl and initdb call's deadline; every pg_ctl that waits gets a shorter `-t`. */
const PG_DEADLINES = { start: 90_000, stop: 90_000, status: 15_000, initdb: 120_000 };
const PG_WAIT_SECONDS = 60;

/**
 * Why `pg_ctl` (or initdb) gave `status`: "exited 1", "could not run", or "did not finish within".
 * @param {number | null | "timeout"} status
 */
function described(status, deadlineMs) {
  if (status === "timeout") return `did not finish within ${Math.round(deadlineMs / 1000)}s`;
  return status === null ? "could not run" : `exited ${status}`;
}

/** The largest Windows PID (a DWORD), and the latest start time (seconds, in 2106) taken as a date. */
const MAX_PID = 2 ** 32 - 1;
const MAX_START = 2 ** 32 - 1;

/** A line of postmaster.pid as a decimal integer from `min` to `max`, else null. */
function decimal(line, min, max) {
  if (!/^-?\d+$/.test(line ?? "")) return null;
  const n = Number(line);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

/** A postmaster.pid line, quoted and cut short for a message. */
const quoted = (line) =>
  JSON.stringify((line ?? "").length > 40 ? `${line.slice(0, 40)}...` : (line ?? ""));

/**
 * A cluster in `dir`\data, run with the installed binaries only (never a PostgreSQL service or its
 * data). `pgCtl(args, { deadlineMs })` and `initdb(args, { deadlineMs })` resolve with the exit
 * status, null when they could not run, or "timeout" (see pgTool). `guard()` throws when `dir` is
 * not the gate's own folder; it runs before any stop or remove. Once a start is attempted, stop()
 * must run, whether the start worked or not.
 *
 * Nothing is signalled until postmaster.pid proves the cluster is the gate's own: its PID is a live
 * process whose executable is `postgresExe`, created at the file's start time, and the file names
 * this data folder. A file that is provably not that is stale: it is removed, signalling nothing,
 * but only once nothing accepts connections on its port. When the gate cannot tell (the process
 * lookup failed, the program is hidden, or the file does not parse fully: a PID, a data folder, a
 * start time and a port, each an integer in range), the file and the data folder are kept, the stop
 * fails, and the message says how to recover by hand.
 * The cluster is down only when the port is closed too, and a pg_ctl that timed out is a failure.
 * `processInfo(pid)` gives a live process's `{ exe, created }`, null when there is none, and
 * throws when it cannot tell.
 */
export class ThrowawayPostgres {
  /**
   * @param {{ dir: string, logFile: string,
   *   pgCtl: (args: string[], opts: { deadlineMs: number }) => Promise<number | null | "timeout">,
   *   initdb: (args: string[], opts: { deadlineMs: number }) => Promise<number | null | "timeout">,
   *   freePort?: () => Promise<number>, guard?: () => void, postgresExe?: string | null,
   *   processInfo?: (pid: number) => Promise<{ exe: string, created: number } | null>,
   *   deadlines?: Partial<Record<"start" | "stop" | "status" | "initdb", number>>,
   *   log?: (message: string) => void }} options
   */
  constructor({
    dir,
    logFile,
    pgCtl,
    initdb,
    freePort: probe = freePort,
    guard = () => {},
    postgresExe = null,
    processInfo: info = async () => null,
    deadlines = {},
    log = () => {},
  }) {
    Object.assign(this, { dir, logFile, pgCtl, initdb, probe, guard, postgresExe, info, log });
    this.deadlines = { ...PG_DEADLINES, ...deadlines };
    this.data = path.join(dir, "data");
    this.port = null;
    this.live = false;
  }

  get #pidFile() {
    return path.join(this.data, "postmaster.pid");
  }

  /**
   * pg_ctl reads a folder with a postgresql.conf but no PG_VERSION as config only and follows its
   * data_directory, which could be another cluster's. The gate runs no pg_ctl on such a folder.
   */
  #checkDataDir() {
    const has = (name) => fs.existsSync(path.join(this.data, name));
    if (has("postgresql.conf") && !has("PG_VERSION")) {
      throw new Refusal(
        `${this.data} has a postgresql.conf but no PG_VERSION (a config-only folder that can point pg_ctl at another cluster); the gate starts and stops nothing there`,
      );
    }
  }

  /** pg_ctl `sub` with its deadline, after checking the data folder. */
  #pgCtl(sub, args) {
    this.#checkDataDir();
    return this.pgCtl(args, { deadlineMs: this.deadlines[sub] });
  }

  /**
   * What postmaster.pid says: "none" (no file), "ours" (the proven, live cluster), "stale" (provably
   * not a live postmaster of this folder, with why) or "unknown" (the gate cannot tell, with why).
   * Sets the port from the file when none is known.
   * @returns {Promise<{ state: "none" } | { state: "ours", pid: number }
   *   | { state: "stale" | "unknown", why: string }>}
   */
  async #identify() {
    let text;
    try {
      text = fs.readFileSync(this.#pidFile, "utf8");
    } catch (e) {
      if (e.code === "ENOENT") return { state: "none" };
      throw e;
    }
    const [pidLine, dataLine, stampLine, portLine] = text.split(/\r?\n/);
    const port = decimal(portLine, 1, 65_535);
    if (this.port === null && port !== null) this.port = port;
    const stale = (why) => ({ state: "stale", why });
    const unknown = (why) => ({ state: "unknown", why });
    // A negative PID is a single-user postgres; a file that does not parse fully could be a startup
    // that crashed mid-write. Neither proves the file is stale, so nothing below runs on it.
    const pid = decimal(pidLine, 1, MAX_PID);
    const stamp = decimal(stampLine, 1, MAX_START);
    const malformed = [
      pid === null && `its PID line is ${quoted(pidLine)}, not a postmaster PID`,
      !dataLine?.trim() && "it names no data folder",
      stamp === null && `its start time is ${quoted(stampLine)}`,
      port === null && `its port is ${quoted(portLine)}`,
    ].filter(Boolean);
    if (malformed.length) return unknown(`it does not parse: ${malformed.join("; ")}`);
    const real = fs.realpathSync.native(this.data);
    if (!samePath(path.resolve(dataLine), real)) {
      return stale(`it names the data folder ${dataLine}, not ${real}`);
    }
    let proc;
    try {
      proc = await this.info(pid);
    } catch (e) {
      return { state: "unknown", why: e.message };
    }
    if (!proc) return stale(`pid ${pid} is not running`);
    if (
      !Number.isSafeInteger(proc.created) ||
      proc.created < 0 ||
      proc.created > MAX_START * 1000
    ) {
      return unknown(`pid ${pid} is running and its creation time is ${proc.created}`);
    }
    if (Math.abs(proc.created - stamp * 1000) > START_TOLERANCE_MS) {
      return stale(
        `pid ${pid} started at ${new Date(proc.created).toISOString()}, not ${new Date(stamp * 1000).toISOString()}`,
      );
    }
    if (!this.postgresExe) return { state: "unknown", why: "the gate's postgres.exe is unknown" };
    if (!proc.exe)
      return { state: "unknown", why: `pid ${pid} is a program Windows does not show` };
    if (!samePath(path.resolve(proc.exe), path.resolve(this.postgresExe))) {
      return stale(`pid ${pid} is ${proc.exe}, not ${this.postgresExe}`);
    }
    return { state: "ours", pid };
  }

  /**
   * Why the cluster is not proven down, or null when it is. Proof needs nothing accepting
   * connections on its port and, unless a stale postmaster.pid was just removed (pg_ctl status
   * would say "not running" from the missing file alone), pg_ctl status saying not running (3) or no
   * postmaster.pid. A status that timed out, says running or could not run (with the file there) is
   * not proof.
   */
  async #notDown(staleRemoved) {
    if (!staleRemoved) {
      const status = await this.#pgCtl("status", ["status", "-D", this.data]);
      if (status === "timeout") return `pg_ctl status ${described(status, this.deadlines.status)}`;
      if (status === 0) return "pg_ctl status says it is running";
      if (status !== 3 && fs.existsSync(this.#pidFile)) {
        return `pg_ctl status ${described(status, this.deadlines.status)} with postmaster.pid there`;
      }
    }
    if (this.port === null) return "its port is unknown";
    if (await portOpen(this.port)) return `port ${this.port} is still open`;
    return null;
  }

  /** Why the cluster may still be running, for a stop that left postmaster.pid and the data alone. */
  #kept(why) {
    return `${why}; kept postmaster.pid and ${this.dir}, signalled nothing; the cluster may still be running (port ${this.port ?? "unknown"})`;
  }

  /**
   * Stops the proven cluster, or removes a stale postmaster.pid once its port is closed; an error
   * message unless the cluster is proven down and no pg_ctl timed out.
   */
  async #stop() {
    let stop = null;
    let staleRemoved = false;
    let notDown;
    try {
      this.#checkDataDir();
      const found = await this.#identify();
      if (found.state === "unknown") {
        const kept = this.#kept(`cannot tell whose postmaster.pid this is (${found.why})`);
        return `${kept}. To recover: confirm no process is using ${this.data}, move the whole ${this.dir} folder aside to another name inside ${path.dirname(this.dir)}, then re-run the gate`;
      } else if (found.state === "stale") {
        if (this.port === null || (await portOpen(this.port))) {
          const port = this.port === null ? "its port is unknown" : `port ${this.port} is open`;
          return this.#kept(`postmaster.pid is stale (${found.why}) but ${port}`);
        }
        this.guard();
        this.log(`postmaster.pid is stale (${found.why}); removed it, signalled nothing`);
        fs.rmSync(this.#pidFile, { force: true });
        staleRemoved = true;
      } else if (found.state === "ours") {
        stop = await this.#pgCtl("stop", [
          "stop",
          "-D",
          this.data,
          "-m",
          "fast",
          "-w",
          "-t",
          String(PG_WAIT_SECONDS),
        ]);
      }
      notDown = await this.#notDown(staleRemoved);
    } catch (e) {
      return e.message;
    }
    if (!notDown && stop !== "timeout") return null;
    const what =
      stop === null
        ? "no proven postmaster to stop"
        : `pg_ctl stop -D ${this.data} ${described(stop, this.deadlines.stop)}`;
    return `${what}${notDown ? `; ${notDown}` : ""}; the cluster may still be running (port ${this.port ?? "unknown"})`;
  }

  /**
   * Stops a cluster an earlier gate left running in `dir`, then removes `dir`; removes nothing while
   * the cluster is not proven down or the gate's port is open.
   */
  async reset() {
    this.guard();
    if (fs.existsSync(this.#pidFile)) {
      this.#checkDataDir();
      const error = await this.#stop();
      if (error) throw new Error(error);
    } else if (this.port !== null && (await portOpen(this.port))) {
      throw new Error(`port ${this.port} is still open; kept ${this.dir}`);
    }
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    this.port = null;
  }

  /** A fresh cluster; returns its URL. */
  async start() {
    await this.reset();
    fs.mkdirSync(this.dir, { recursive: true });
    const init = await this.initdb(
      ["-D", this.data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-instructions"],
      { deadlineMs: this.deadlines.initdb },
    );
    if (init !== 0) throw new Error(`initdb ${described(init, this.deadlines.initdb)}`);
    this.port = await this.probe();
    this.live = true;
    const status = await this.#pgCtl("start", pgStartArgs(this.data, this.port, this.logFile));
    if (status !== 0) throw new Error(`pg_ctl start ${described(status, this.deadlines.start)}`);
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

// ---------------------------------------------------------------- arguments

/**
 * The gate's command line: a target (ref, SHA or PR number) or `--clean`, an optional
 * `--work-root`, and `--post-status` (off unless given), which needs a target.
 * @returns {{ clean: boolean, postStatus: boolean, workRoot: string, target: string | null }}
 */
export function parseArgs(argv, defaultWorkRoot = GATE_BASE) {
  const args = { clean: false, postStatus: false, workRoot: defaultWorkRoot, target: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    else if (a === "--clean") args.clean = true;
    else if (a === "--post-status") args.postStatus = true;
    else if (a === "--work-root") args.workRoot = argv[++i] ?? "";
    else if (a.startsWith("-")) throw new Refusal(`unknown option ${a}`);
    else if (args.target) throw new Refusal(`unexpected argument ${a}`);
    else if (!/^[\w./@^~-]+$/.test(a)) throw new Refusal(`not a ref, SHA or PR number: ${a}`);
    else args.target = a;
  }
  if (!args.target && !args.clean) throw new Refusal("give a ref, SHA or PR number, or --clean");
  if (args.postStatus && !args.target) throw new Refusal("--post-status needs a commit to gate");
  return args;
}

/** `ms` as minutes and seconds, such as 12m03s. */
export const minutes = (ms) =>
  `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}s`;

// ---------------------------------------------------------------- commit status

/** The GitHub repository origin must be; --post-status posts to it and nowhere else. */
export const GATE_REPO = "DerekHertz/UnderWraps";
/** The commit status context the gate posts with --post-status. */
export const STATUS_CONTEXT = "gate/underwraps";
/** GitHub's limit on a commit status description, in characters. */
export const STATUS_DESCRIPTION_MAX = 140;
/** The description of the error status for a run that was interrupted or crashed. */
export const DID_NOT_FINISH = "gate did not finish";
const GH_DEADLINE_MS = 30_000;
/** Every gh call names the host, so a GH_HOST or enterprise sign-in never redirects it. */
const GH_HOST = ["--hostname", "github.com"];

/** `owner/repo` of a github.com remote URL (https or ssh), or null. */
export function githubRepo(url) {
  const m =
    /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(
      String(url ?? "").trim(),
    );
  return m ? m[1] : null;
}

// No leading \b: a token right after "_" or another word character is still a token.
const TOKENISH = /gh[opusr]_[A-Za-z0-9]{16,}|github_pat_\w{20,}/g;

/** `text` with anything shaped like a GitHub token replaced, for a description or a log line. */
export const redact = (text) => String(text).replace(TOKENISH, "[redacted]");

/** `text` redacted and cut to GitHub's description limit. */
export function statusDescription(text) {
  const clean = redact(text);
  return clean.length <= STATUS_DESCRIPTION_MAX
    ? clean
    : `${clean.slice(0, STATUS_DESCRIPTION_MAX - 3)}...`;
}

/**
 * `gh` (the GitHub CLI) run through runBounded with its own deadline and the cleaned env, which
 * carries no token variable, so gh uses the sign-in it stored itself. Resolves with the exit status
 * (null when gh could not run or timed out) and stdout; `quiet` discards stdout. stderr is never
 * read. `command` replaces "gh" (tests).
 * @returns {(args: string[], opts?: { quiet?: boolean }) =>
 *   Promise<{ status: number | null, stdout: string, timedOut?: boolean }>}
 */
export function ghRunner(env, { command = ["gh"], deadlineMs = GH_DEADLINE_MS } = {}) {
  const ghEnv = withVars(env, { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" });
  const [exe, ...lead] = command;
  return (args, { quiet = false } = {}) =>
    runBounded(exe, [...lead, ...args], {
      env: ghEnv,
      deadlineMs,
      stdio: ["ignore", quiet ? "ignore" : "pipe", "ignore"],
    });
}

/**
 * Why a gh call failed, from its exit status and GitHub's error message. The message is redacted
 * before it is cut to 200 characters, so a token cut at that point cannot slip past redaction.
 */
function ghProblem(r) {
  if (r.status === null) return r.timedOut ? "gh did not answer in time" : "gh could not run";
  let message = "";
  try {
    message = String(JSON.parse(r.stdout).message ?? "");
  } catch {}
  message = redact(message).slice(0, 200);
  return redact(`gh exited ${r.status}${message ? `: ${message}` : ""}`);
}

/**
 * The status to post when the gate ends: error when it crashed or was stopped after the pending
 * status; success only when it exited 0, every recorded step passed, and the commit it checked out
 * (`head`) is the posted `sha`; failure otherwise, naming the failed steps.
 * @param {{ sha: string, head: string | null, code: number, crashed?: boolean,
 *   results: { id: string, exitCode?: number | null, skipped?: string, ms?: number }[],
 *   ms: number }} outcome
 * @returns {{ state: "success" | "failure" | "error", description: string }}
 */
export function finalStatus({ sha, head, code, crashed = false, results, ms }) {
  if (crashed) return { state: "error", description: DID_NOT_FINISH };
  const failed = [
    ...new Set(results.filter((r) => !r.skipped && r.exitCode !== 0).map((r) => r.id)),
  ];
  const passed =
    code === 0 &&
    head === sha &&
    results.length > 0 &&
    !failed.length &&
    results.every((r) => !r.skipped);
  if (passed)
    return { state: "success", description: statusDescription(`passed in ${minutes(ms)}`) };
  const why = failed.length
    ? `${failed.join(", ")}`
    : head !== sha
      ? `checked out ${head ? head.slice(0, 12) : "nothing"}, not ${sha.slice(0, 12)}`
      : `exit ${code}`;
  return { state: "failure", description: statusDescription(`failed in ${minutes(ms)}: ${why}`) };
}

/**
 * The gate's `gate/underwraps` commit status. Disabled (the default) it posts nothing and every
 * method is a no-op. Enabled: check() refuses unless gh is signed in; start(sha) refuses a commit
 * GitHub does not have, then posts pending; finish(outcome) posts finalStatus once and returns the
 * exit code (non-zero when the post failed or the status is not success); abandon() posts error when
 * pending was posted and no final status was started. After the first final post nothing else is
 * posted, so a failure is never followed by a success.
 */
export class CommitStatus {
  #gh;
  #repo;
  #log;
  #enabled;
  #sha = null;
  /** @type {"idle" | "pending" | "final"} */
  #phase = "idle";
  /** @type {Promise<string | null> | null} */
  #final = null;

  /**
   * @param {{ enabled?: boolean, gh: ReturnType<typeof ghRunner>, repo?: string,
   *   log?: (line: string) => void }} options
   */
  constructor({ enabled = false, gh, repo = GATE_REPO, log = (line) => console.log(line) }) {
    this.#enabled = enabled;
    this.#gh = gh;
    this.#repo = repo;
    this.#log = (line) => log(redact(line));
  }

  /** A Refusal unless gh runs and is signed in to github.com. Its output is discarded. */
  async check() {
    if (!this.#enabled) return;
    const r = await this.#gh(["auth", "status", ...GH_HOST], { quiet: true });
    if (r.status === null) {
      throw new Refusal(
        `--post-status needs the GitHub CLI (gh), which ${r.timedOut ? "did not answer" : "could not run"}; install it or leave out --post-status`,
      );
    }
    if (r.status !== 0) {
      throw new Refusal(
        "--post-status needs gh signed in to github.com (gh auth login); it is not, so nothing ran",
      );
    }
  }

  /** Refuses unless origin's URL is the pinned repository. */
  checkOrigin(url) {
    if (!this.#enabled) return;
    const repo = githubRepo(url);
    if (!repo || repo.toLowerCase() !== this.#repo.toLowerCase()) {
      throw new Refusal(`--post-status posts to ${this.#repo}, but origin is not that repository`);
    }
  }

  async #post(state, description) {
    const r = await this.#gh([
      "api",
      "--method",
      "POST",
      `repos/${this.#repo}/statuses/${this.#sha}`,
      "-f",
      `state=${state}`,
      "-f",
      `context=${STATUS_CONTEXT}`,
      "-f",
      `description=${statusDescription(description)}`,
      ...GH_HOST,
    ]);
    let posted = null;
    try {
      posted = JSON.parse(r.stdout);
    } catch {}
    if (r.status === 0 && posted?.state === state && posted?.context === STATUS_CONTEXT) {
      return null;
    }
    return ghProblem(r);
  }

  /** Refuses a SHA GitHub does not have, then posts pending; a Refusal when that post fails. */
  async start(sha) {
    if (!this.#enabled) return;
    if (this.#phase !== "idle") throw new Error("the commit status was already started");
    if (!/^[0-9a-f]{40}$/.test(sha))
      throw new Refusal(`--post-status needs a full SHA, not ${sha}`);
    const found = await this.#gh([
      "api",
      `repos/${this.#repo}/commits/${sha}`,
      "--jq",
      ".sha",
      ...GH_HOST,
    ]);
    if (found.status !== 0 || found.stdout.trim() !== sha) {
      throw new Refusal(
        `--post-status: github.com/${this.#repo} has no commit ${sha} (${ghProblem(found)}); push it first`,
      );
    }
    this.#sha = sha;
    const problem = await this.#post("pending", "gate running");
    if (problem)
      throw new Refusal(`could not post the pending ${STATUS_CONTEXT} status: ${problem}`);
    this.#phase = "pending";
    this.#log(`  status   ${STATUS_CONTEXT} pending on ${sha}`);
  }

  /**
   * Posts the end status (see finalStatus) once; returns `outcome.code`, or 1 in its place when the
   * post failed or the status is not success.
   * @param {Omit<Parameters<typeof finalStatus>[0], "sha">} outcome
   */
  async finish(outcome) {
    if (!this.#enabled || this.#phase !== "pending") return outcome.code;
    this.#phase = "final";
    const { state, description } = finalStatus({
      ...outcome,
      sha: /** @type {string} */ (this.#sha),
    });
    this.#final = this.#post(state, description);
    const problem = await this.#final;
    if (problem) {
      this.#log(
        `${STATUS_CONTEXT} ${state} status was NOT posted on ${this.#sha} (${problem}); GitHub still shows it pending`,
      );
      return outcome.code || 1;
    }
    this.#log(`${STATUS_CONTEXT} ${state} posted on ${this.#sha}: ${description}`);
    return state === "success" ? outcome.code : outcome.code || 1;
  }

  /** Best effort, for an interrupted run: error unless a final status was started, which it awaits. */
  async abandon() {
    if (!this.#enabled) return;
    if (this.#phase === "final") {
      await this.#final;
      return;
    }
    if (this.#phase !== "pending") return;
    this.#phase = "final";
    this.#final = this.#post("error", DID_NOT_FINISH);
    const problem = await this.#final;
    this.#log(
      problem
        ? `${STATUS_CONTEXT} error status was NOT posted on ${this.#sha} (${problem}); GitHub still shows it pending`
        : `${STATUS_CONTEXT} error posted on ${this.#sha}: ${DID_NOT_FINISH}`,
    );
  }
}
