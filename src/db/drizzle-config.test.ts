import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";

const repo = process.cwd();
const drizzleKit = path.join(repo, "node_modules", "drizzle-kit", "bin.cjs");

let projectDir: string;
afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

/** Runs `drizzle-kit migrate` with this repo's config from a scratch project dir. */
function migrateFrom(envLocal: string, shellEnv: Record<string, string> = {}) {
  projectDir = mkdtempSync(path.join(tmpdir(), "gift-drizzle-config-"));
  cpSync(path.join(repo, "drizzle"), path.join(projectDir, "drizzle"), { recursive: true });
  writeFileSync(path.join(projectDir, ".env.local"), envLocal);
  // A developer's shell, not vitest's: no NODE_ENV=test (which makes Next skip
  // .env.local) and no database variables unless the case sets them.
  const env = { ...process.env, ...shellEnv };
  for (const key of ["NODE_ENV", "DATABASE_URL", "PGLITE_DATA_DIR", "__NEXT_PROCESSED_ENV"]) {
    if (!(key in shellEnv)) delete env[key];
  }
  const run = spawnSync(
    process.execPath,
    [drizzleKit, "migrate", "--config", path.join(repo, "drizzle.config.ts")],
    { cwd: projectDir, env, encoding: "utf8", timeout: 60_000 },
  );
  expect(run.status, run.stdout + run.stderr).toBe(0);
}

async function tablesIn(dataDir: string) {
  const db = new PGlite(path.join(projectDir, dataDir));
  try {
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from information_schema.tables where table_name = 'kid_managers'",
    );
    return rows[0].n;
  } finally {
    await db.close();
  }
}

describe("pnpm db:migrate (drizzle.config.ts)", () => {
  it("migrates the PGlite directory named only in .env.local, not ./.pglite", async () => {
    migrateFrom("PGLITE_DATA_DIR=./from-env-local\n");
    expect(existsSync(path.join(projectDir, ".pglite"))).toBe(false);
    expect(await tablesIn("from-env-local")).toBe(1);
  }, 90_000);

  it("lets a shell value override .env.local, as Next does", async () => {
    migrateFrom("PGLITE_DATA_DIR=./from-env-local\n", { PGLITE_DATA_DIR: "./from-shell" });
    expect(existsSync(path.join(projectDir, "from-env-local"))).toBe(false);
    expect(await tablesIn("from-shell")).toBe(1);
  }, 90_000);
});
