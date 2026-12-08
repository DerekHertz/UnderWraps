// Pure logic for scripts/merge-gate.mjs, tested in scripts/merge-gate.test.ts.
import path from "node:path";

/** The setup action's install (.github/actions/setup/action.yml), run first. */
export const INSTALL = "pnpm install --frozen-lockfile";

/**
 * What the CI workflow runs on a pull request, in file order. Each job's services and env names are
 * what the gate provides itself: a throwaway Postgres cluster for TEST_POSTGRES_URL, and Chromium for
 * the job that installs Playwright browsers. `workflowDrift` holds this list to .github/workflows/ci.yml.
 */
export const GATE_STEPS = [
  { job: "lint", command: "pnpm lint", services: [], env: [], browsers: false },
  { job: "lint", command: "pnpm format:check", services: [], env: [], browsers: false },
  { job: "typecheck", command: "pnpm typecheck", services: [], env: [], browsers: false },
  {
    job: "unit",
    command: "pnpm test",
    services: ["postgres"],
    env: ["TEST_POSTGRES_URL"],
    browsers: false,
  },
  { job: "e2e", command: "pnpm test:e2e", services: [], env: [], browsers: true },
];

/**
 * The jobs in a GitHub Actions workflow as the gate needs them: name, job-level `if`, service and
 * env names, and each step's `run` and step-level `if`. Reads only the indentation GitHub's own
 * examples use (two spaces per level), which is all ci.yml uses; anything else reads as no jobs.
 */
export function parseWorkflow(text) {
  const jobs = [];
  let inJobs = false;
  let job = null;
  let block = null;
  let step = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "");
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (/^\S/.test(line)) {
      inJobs = line === "jobs:";
      job = null;
      continue;
    }
    if (!inJobs) continue;
    let m;
    if ((m = line.match(/^ {2}([\w-]+):\s*$/))) {
      job = { name: m[1], if: null, services: [], env: [], steps: [] };
      jobs.push(job);
      block = null;
      continue;
    }
    if (!job) continue;
    if ((m = line.match(/^ {4}([\w-]+):\s*(.*)$/))) {
      block = m[1];
      if (block === "if") job.if = m[2];
      continue;
    }
    if (block === "services" && (m = line.match(/^ {6}([\w-]+):\s*$/))) job.services.push(m[1]);
    else if (block === "env" && (m = line.match(/^ {6}([\w-]+):/))) job.env.push(m[1]);
    else if (block === "steps") {
      if ((m = line.match(/^ {6}- (.*)$/))) {
        step = { run: null, if: null };
        job.steps.push(step);
        readStepKey(step, m[1]);
      } else if (step && (m = line.match(/^ {8}(\S.*)$/))) readStepKey(step, m[1]);
    }
  }
  return jobs;
}

function readStepKey(step, text) {
  const m = text.match(/^(run|if):\s*(.*)$/);
  if (m) step[m[1]] = m[2].trim();
}

/** A job runs on pull requests unless its `if` limits it to push events. */
function runsOnPullRequests(job) {
  return !/github\.event_name\s*==\s*'push'/.test(job.if ?? "");
}

/** The package-script steps CI runs on a pull request, as GATE_STEPS describes them. */
export function ciSteps(text) {
  return parseWorkflow(text)
    .filter(runsOnPullRequests)
    .flatMap((job) =>
      job.steps
        .filter((s) => s.run && !s.if && /^pnpm [\w:-]+$/.test(s.run))
        .map((s) => ({
          job: job.name,
          command: s.run,
          services: job.services,
          env: job.env,
          browsers: job.steps.some((x) => /playwright install/.test(x.run ?? "")),
        })),
    );
}

/** Each way `steps` differs from what the workflow runs on a pull request; empty when they match. */
export function workflowDrift(text, steps = GATE_STEPS) {
  const ci = ciSteps(text);
  const show = (s) => (s ? `${s.job}: ${s.command}` : "nothing");
  const problems = [];
  for (let i = 0; i < Math.max(ci.length, steps.length); i++) {
    const [want, have] = [ci[i], steps[i]];
    if (!want || !have || want.job !== have.job || want.command !== have.command) {
      problems.push(`step ${i + 1}: CI runs ${show(want)}, the gate runs ${show(have)}`);
      continue;
    }
    for (const key of ["services", "env"]) {
      if (want[key].join(",") !== have[key].join(",")) {
        problems.push(`${show(want)}: CI ${key} [${want[key]}], the gate provides [${have[key]}]`);
      }
    }
    if (want.browsers !== have.browsers) {
      problems.push(
        `${show(want)}: CI ${want.browsers ? "installs" : "does not install"} browsers`,
      );
    }
  }
  return problems;
}

/**
 * Inherited variables that could point a build, a cache or a test at another checkout or a real
 * database, or change what the suites do: Next.js and Turbopack settings, Vitest and Vite, Playwright
 * and the e2e ports and server reuse, the app's own config (auth, dev UI, database URLs, Vercel),
 * node-postgres's PG* (which covers PGLITE_DATA_DIR), Node options, CI flags (GITHUB_ACTIONS picks
 * CI's worker counts), and the npm_* and INIT_CWD values pnpm sets for the checkout that ran `pnpm gate`.
 */
const STRIP = [
  /^_*NEXT/,
  /^TURBO/,
  /^VITE/,
  /^PLAYWRIGHT/,
  /^PW_/,
  /^E2E_/,
  /^VERIFY_/,
  /^AUTH_/,
  /^GIFT_/,
  /^DATABASE_URL/,
  /^TEST_POSTGRES_URL$/,
  /^PG/,
  /^VERCEL/,
  /^NODE_(ENV|OPTIONS|PATH)$/,
  /^CI$/,
  /^GITHUB_/,
  /^NPM_/,
  /^PNPM_SCRIPT_SRC_DIR$/,
  /^INIT_CWD$/,
  /^TE?MP(DIR)?$/,
];

/** Machine-level caches the gate may share, only while they are on F:. */
const SHARED_CACHES = ["PLAYWRIGHT_BROWSERS_PATH", "npm_config_cache"];

const onF = (p) => typeof p === "string" && /^[Ff]:[\\/]/.test(p);

/**
 * The environment for every gate step: `base` without anything in STRIP (any case, as Windows
 * names are), plus CI=1 as GitHub sets it, the gate's own temp folder, and the shared caches on F:
 * from `base` or, when the shell lacks them, from `machine` (the user's saved environment).
 * @returns {Record<string, string>}
 */
export function gateEnv(base, { tmpDir, machine = {} }) {
  const env = {};
  for (const [key, value] of Object.entries(base)) {
    if (!STRIP.some((re) => re.test(key.toUpperCase()))) env[key] = value;
  }
  for (const name of SHARED_CACHES) {
    const lookup = (vars) =>
      Object.entries(vars).find(([k]) => k.toUpperCase() === name.toUpperCase())?.[1];
    const value = [lookup(base), lookup(machine)].find(onF);
    if (value) env[name] = value;
  }
  return {
    ...env,
    CI: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    FORCE_COLOR: "0",
    TEMP: tmpDir,
    TMP: tmpDir,
    TMPDIR: tmpDir,
  };
}

/**
 * The work root as an absolute path on F:, or an error. Refuses C:, D:, any other drive, relative
 * and UNC paths, the drive root, and (given `realpath`) a folder that resolves off F: through a
 * junction or subst.
 */
export function checkWorkRoot(dir, realpath = (p) => p) {
  if (!onF(dir))
    throw new Error(`work root must be an absolute path on F:, not ${dir || "(empty)"}`);
  const resolved = path.win32.normalize(dir).replace(/[\\]+$/, "");
  if (!/^[Ff]:\\[^\\]/.test(resolved))
    throw new Error(`work root must be a folder on F:, not ${dir}`);
  const real = realpath(resolved);
  if (!onF(real)) throw new Error(`work root ${resolved} resolves to ${real}, which is not on F:`);
  return resolved;
}

/**
 * One line per step and the gate's exit code: 0 only when there was at least one step and every
 * step exited 0. A skipped step (setup failed first) or a step with no exit code fails the gate.
 */
export function summarize(results) {
  const width = Math.max(0, ...results.map((r) => r.id.length));
  const lines = results.map((r) => {
    const status = r.skipped ? "SKIP" : r.exitCode === 0 ? "PASS" : "FAIL";
    const detail = r.skipped
      ? r.skipped
      : `${(r.ms / 1000).toFixed(1)}s${r.exitCode === 0 ? "" : `, exit ${r.exitCode ?? "none"}`}`;
    const log = status === "FAIL" && r.log ? `  (${r.log})` : "";
    return `${status}  ${r.id.padEnd(width)}  ${detail}${log}`;
  });
  const passed = results.length > 0 && results.every((r) => !r.skipped && r.exitCode === 0);
  return { lines, exitCode: passed ? 0 : 1 };
}
