// `pnpm verify`: drives every M1 user flow in a real browser at 390x844 and 1440x900 against a
// local `next dev` with fake data, then prints a pass/fail summary and exits non-zero on any
// failure. Local and CI only; it never targets a deployed app. See .claude/skills/verify-gift-app.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const port = Number(process.env.VERIFY_PORT ?? 3200);
const artifacts = path.resolve(root, process.env.VERIFY_ARTIFACTS ?? "verification-artifacts");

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

// Evidence of earlier runs is replaced; this run's survives teardown.
rmSync(artifacts, { recursive: true, force: true });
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
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: {
        ...process.env,
        VERIFY_PORT: String(port),
        VERIFY_ARTIFACTS: artifacts,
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

const resultsDir = path.join(artifacts, "results");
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
    if (r.screenshot) console.log(`    screenshot: verification-artifacts/${r.screenshot}`);
  }
}
const passed = results.filter((r) => r.status === "pass").length;
const ok = status === 0 && failing.length === 0 && missing.length === 0 && passed > 0;
console.log(
  `\nverify: ${ok ? "PASS" : "FAIL"} - ${passed}/${results.length} steps passed` +
    (failing.length ? `; failing: ${[...new Set(failing.map((r) => r.id))].join(", ")}` : "") +
    (missing.length ? `; no results for: ${missing.join(", ")}` : "") +
    `\nscreenshots: ${path.relative(root, artifacts)}/{phone,laptop}/`,
);
process.exit(ok ? 0 : 1);
