// `pnpm verify`: drives every M1 user flow in a real browser at 390x844 and 1440x900 against a
// local `next dev` with fake data, then prints a pass/fail summary and exits non-zero on any
// failure. Local and CI only; it never targets a deployed app. See .claude/skills/verify-gift-app.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  rmSync,
} from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const port = Number(process.env.VERIFY_PORT ?? 3200);

function portInUse(p) {
  return new Promise((resolve) => {
    const probe = net.connect({ port: p, host: "127.0.0.1" });
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`verify: VERIFY_PORT must be a port number, got "${process.env.VERIFY_PORT}".`);
  process.exit(2);
}
if (await portInUse(port)) {
  console.error(
    `verify: port ${port} is already in use. Verify never drives a server it didn't start.\n` +
      "Free the port or pick another: VERIFY_PORT=3300 pnpm verify",
  );
  process.exit(2);
}

// `pnpm verify --list` and `pnpm verify --project phone|laptop` are the only extra arguments, passed
// to Playwright: the same lifecycle and cleanup, but no journey summary since the run may not cover
// every step. Anything else is refused, so no Playwright flag (--output, --reporter, --config, ...)
// can write outside the run directory.
const passthrough = [];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  const project =
    arg === "--project"
      ? args[++i]
      : arg.startsWith("--project=")
        ? arg.slice("--project=".length)
        : null;
  if (arg === "--list") passthrough.push(arg);
  else if (project === "phone" || project === "laptop") passthrough.push("--project", project);
  else {
    console.error(
      `verify: unsupported argument "${arg}". Only --list and --project phone|laptop are accepted; ` +
        "output always goes to this run's own directory.",
    );
    process.exit(2);
  }
}

// Every run writes into a fresh directory this script creates itself, verification-artifacts/<UTC
// timestamp>/. Nothing existing is ever deleted or overwritten (mkdir on the leaf is not recursive,
// so it fails if the name is taken), and there is deliberately no way to point the output elsewhere.
// Older runs are not pruned: delete them by hand; the folder is gitignored.
const runDir = path.join(
  root,
  "verification-artifacts",
  new Date().toISOString().replace(/[:.]/g, "-"),
);
try {
  mkdirSync(path.dirname(runDir), { recursive: true });
  mkdirSync(runDir);
} catch (err) {
  console.error(`verify: cannot create a fresh run directory ${runDir}: ${err.message}`);
  process.exit(2);
}
const dbRoot = mkdtempSync(path.join(tmpdir(), "gift-app-verify-"));

let status;
try {
  const run = spawnSync(
    process.execPath,
    [
      path.join(root, "node_modules", "@playwright", "test", "cli.js"),
      "test",
      "-c",
      "verify/playwright.config.ts",
      ...passthrough,
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        VERIFY_PORT: String(port),
        VERIFY_RUN_DIR: runDir,
        VERIFY_DB_ROOT: dbRoot,
        CI: process.env.CI ?? "1",
      },
    },
  );
  status = run.status ?? 1;
} finally {
  // Playwright stops the dev server it started; remove only the scratch database.
  rmSync(dbRoot, { recursive: true, force: true });
}

if (passthrough.length > 0) {
  // `--list` writes nothing; drop the run directory we made if it is still empty (rmdir only ever
  // removes an empty directory).
  try {
    rmdirSync(runDir);
  } catch {}
  process.exit(status);
}

const resultsDir = path.join(runDir, "results");
const files = existsSync(resultsDir)
  ? readdirSync(resultsDir).filter((f) => f.endsWith(".json"))
  : [];
const results = files.flatMap((f) => JSON.parse(readFileSync(path.join(resultsDir, f), "utf8")));
const viewports = ["phone", "laptop"];
const label = { phone: "phone 390x844", laptop: "laptop 1440x900" };

console.log("\n=== verify summary ===");
for (const vp of viewports) {
  const rows = results.filter((r) => r.viewport === vp);
  if (rows.length === 0) {
    console.log(`\n${label[vp]}: NO RESULTS (the harness failed before driving any step)`);
    continue;
  }
  console.log(`\n${label[vp]}`);
  for (const r of rows) {
    const mark = { pass: "PASS", fail: "FAIL", skipped: "SKIP" }[r.status];
    const note = r.status === "skipped" ? ` (${r.error})` : "";
    console.log(`  ${mark}  ${String(r.n).padStart(2, "0")} ${r.id} - ${r.title}${note}`);
  }
}

const failing = results.filter((r) => r.status === "fail");
const missing = viewports.filter((vp) => !results.some((r) => r.viewport === vp));
if (failing.length > 0) {
  console.log("\nFailing steps:");
  for (const r of failing) {
    console.log(`\n  [${r.viewport}] step ${String(r.n).padStart(2, "0")} ${r.id} - ${r.title}`);
    console.log(
      r.error
        .split("\n")
        .map((l) => `    ${l}`)
        .join("\n"),
    );
    if (r.screenshot) console.log(`    screenshot: ${path.relative(root, runDir)}/${r.screenshot}`);
  }
}
const passed = results.filter((r) => r.status === "pass").length;
const ok = status === 0 && failing.length === 0 && missing.length === 0 && passed > 0;
console.log(
  `\nverify: ${ok ? "PASS" : "FAIL"} - ${passed}/${results.length} steps passed` +
    (failing.length ? `; failing: ${[...new Set(failing.map((r) => r.id))].join(", ")}` : "") +
    (missing.length ? `; no results for: ${missing.join(", ")}` : "") +
    `\nrun directory: ${runDir}\nscreenshots: ${path.relative(root, runDir)}/{phone,laptop}/`,
);
process.exit(ok ? 0 : 1);
