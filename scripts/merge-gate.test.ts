import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GATE_STEPS,
  INSTALL,
  checkWorkRoot,
  ciSteps,
  gateEnv,
  summarize,
  workflowDrift,
} from "./merge-gate-lib.mjs";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");
const ci = read(".github/workflows/ci.yml");

/** ci.yml with `find` replaced once; throws if the anchor is gone, so a test can't go stale. */
function edited(find: string, replace: string) {
  if (!ci.includes(find)) throw new Error(`ci.yml no longer contains ${find}`);
  return ci.replace(find, replace);
}

describe("merge gate: CI steps", () => {
  it("runs what ci.yml runs on a pull request, in file order", () => {
    expect(workflowDrift(ci)).toEqual([]);
    expect(ciSteps(ci).map((s) => `${s.job}: ${s.command}`)).toEqual([
      "lint: pnpm lint",
      "lint: pnpm format:check",
      "typecheck: pnpm typecheck",
      "unit: pnpm test",
      "e2e: pnpm test:e2e",
    ]);
  });

  it("installs the way the setup action does", () => {
    expect(read(".github/actions/setup/action.yml")).toContain(`- run: ${INSTALL}\n`);
  });

  it.each([
    [
      "a new step",
      edited("      - run: pnpm test\n", "      - run: pnpm test\n      - run: pnpm verify\n"),
    ],
    ["a renamed script", edited("- run: pnpm lint\n", "- run: pnpm lint:ci\n")],
    ["a dropped step", edited("      - run: pnpm format:check\n", "")],
    ["a renamed job", edited("  unit:\n", "  units:\n")],
    [
      "jobs in another order",
      edited("  lint:\n", "  zz-moved:\n    steps:\n      - run: pnpm typecheck\n  lint:\n"),
    ],
    [
      "no Postgres service",
      edited("    services:\n      postgres:\n", "    services:\n      mysql:\n"),
    ],
    ["another env name", edited("      TEST_POSTGRES_URL:", "      OTHER_URL:")],
    ["verify on pull requests", edited("    if: github.event_name == 'push'\n", "")],
    ["e2e without browsers", ci.replaceAll("playwright install", "playwright nothing")],
    ["an empty workflow", ""],
  ])("reports drift: %s", (_name, text) => {
    expect(workflowDrift(text)).not.toEqual([]);
  });

  it("reports a gate list that is out of date with the workflow", () => {
    expect(workflowDrift(ci, GATE_STEPS.slice(1))).not.toEqual([]);
    expect(workflowDrift(ci, [GATE_STEPS[2], GATE_STEPS[0], ...GATE_STEPS.slice(1)])).not.toEqual(
      [],
    );
  });
});

describe("merge gate: environment", () => {
  const poisoned = {
    PATH: "C:\\bin",
    USERPROFILE: "C:\\Users\\x",
    DATABASE_URL: "postgres://prod",
    database_url_unpooled: "postgres://prod",
    TEST_POSTGRES_URL: "postgres://shared",
    PGHOST: "db.example",
    PgPassword: "x",
    PGLITE_DATA_DIR: "C:\\other\\.pglite",
    NEXT_DIST_DIR: "C:\\other\\.next",
    __NEXT_PRIVATE_X: "1",
    NEXTAUTH_URL: "http://x",
    TURBOPACK_CACHE: "C:\\other",
    VITEST_CACHE_DIR: "C:\\other\\.vitest",
    VITE_CACHE_DIR: "C:\\other\\.vite",
    E2E_REUSE_SERVER: "1",
    E2E_PORT: "4000",
    E2E_DB_ROOT: "C:\\other",
    PLAYWRIGHT_HTML_REPORT: "C:\\other\\report",
    PW_TEST_HTML_REPORT_OPEN: "always",
    VERIFY_PORT: "3300",
    AUTH_SECRET: "real",
    AUTH_TEST_MODE: "1",
    GIFT_DEV_UI: "1",
    VERCEL_ENV: "production",
    GITHUB_ACTIONS: "true",
    CI: "false",
    NODE_ENV: "production",
    NODE_OPTIONS: "--require C:\\other\\hook.js",
    npm_package_json: "C:\\other\\package.json",
    npm_config_user_agent: "pnpm",
    INIT_CWD: "C:\\other",
    PNPM_SCRIPT_SRC_DIR: "C:\\other",
    TEMP: "C:\\Temp",
    Tmp: "C:\\Temp",
  };

  it("drops every inherited path into another checkout, database or CI setting", () => {
    expect(gateEnv(poisoned, { tmpDir: "F:\\gate\\UnderWraps\\tmp" })).toEqual({
      PATH: "C:\\bin",
      USERPROFILE: "C:\\Users\\x",
      CI: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      FORCE_COLOR: "0",
      TEMP: "F:\\gate\\UnderWraps\\tmp",
      TMP: "F:\\gate\\UnderWraps\\tmp",
      TMPDIR: "F:\\gate\\UnderWraps\\tmp",
    });
  });

  it("keeps the shared browser and npm caches only on F:", () => {
    const tmpDir = "F:\\gate\\UnderWraps\\tmp";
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
    expect(gateEnv({}, { tmpDir, machine: { npm_config_cache: "C:\\npm" } })).not.toHaveProperty(
      "npm_config_cache",
    );
  });
});

describe("merge gate: work root", () => {
  it("takes a folder on F:", () => {
    expect(checkWorkRoot("F:\\gate\\UnderWraps")).toBe("F:\\gate\\UnderWraps");
    expect(checkWorkRoot("f:/gate/UnderWraps/")).toBe("f:\\gate\\UnderWraps");
  });

  it.each([
    "C:\\gate\\UnderWraps",
    "D:\\gate\\UnderWraps",
    "gate\\UnderWraps",
    "/gate/UnderWraps",
    "\\\\server\\share\\gate",
    "\\\\?\\F:\\gate",
    "F:gate",
    "F:\\",
    "F:",
    "",
  ])("refuses %j", (dir) => {
    expect(() => checkWorkRoot(dir)).toThrow(/F:/);
  });

  it("refuses an F: folder that resolves to another drive", () => {
    expect(() => checkWorkRoot("F:\\gate\\UnderWraps", () => "D:\\elsewhere")).toThrow(
      "resolves to D:\\elsewhere",
    );
  });

  it("the script exits 2 before touching anything when the work root is off F:", () => {
    const script = join(root, "scripts/merge-gate.mjs");
    for (const dir of ["D:\\gate\\UnderWraps", "C:\\gate\\UnderWraps"]) {
      const r = spawnSync(process.execPath, [script, "HEAD", "--work-root", dir], {
        encoding: "utf8",
      });
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("work root must be an absolute path on F:");
    }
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
