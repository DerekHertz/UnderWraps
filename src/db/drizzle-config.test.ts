import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";

const repo = process.cwd();
const require = createRequire(import.meta.url);
const drizzleKitBin = path.join(repo, "node_modules", "drizzle-kit", "bin.cjs");
const nextEnv = require.resolve("@next/env");
const config = path.join(repo, "drizzle.config.ts");
const DB_VARS = ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "PGLITE_DATA_DIR"] as const;

let projectDir: string;
afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

/** A scratch project holding only the migrations and the given .env* files. */
function scratchProject(files: Record<string, string>) {
  projectDir = mkdtempSync(path.join(tmpdir(), "gift-drizzle-config-"));
  cpSync(path.join(repo, "drizzle"), path.join(projectDir, "drizzle"), { recursive: true });
  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(path.join(projectDir, name), contents);
  }
}

/** A developer's shell, not vitest's: no NODE_ENV=test (which makes Next skip .env.local). */
function shell(vars: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of ["NODE_ENV", "__NEXT_PROCESSED_ENV", ...DB_VARS]) delete env[key];
  return { ...env, ...vars };
}

/**
 * Runs exactly what `pnpm db:migrate` runs (the package.json script), from the
 * scratch project, against this repo's drizzle.config.ts.
 */
function dbMigrate(env: NodeJS.ProcessEnv) {
  const scripts = JSON.parse(readFileSync(path.join(repo, "package.json"), "utf8")).scripts;
  const [cmd, ...args] = (scripts["db:migrate"] as string).split(" ");
  // pnpm resolves bins from node_modules/.bin and paths from the repo root;
  // do the same explicitly, since cwd is the scratch project.
  const argv =
    cmd === "drizzle-kit"
      ? [drizzleKitBin, ...args]
      : cmd === "node"
        ? [path.resolve(repo, args[0]), ...args.slice(1)]
        : expect.unreachable(`unexpected db:migrate script: ${scripts["db:migrate"]}`);
  return run([...argv, "--config", config], env);
}

function run(argv: string[], env: NodeJS.ProcessEnv) {
  // Async, so fake database listeners in this process can accept connections.
  const child = spawn(process.execPath, argv, { cwd: projectDir, env, timeout: 60_000 });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  return new Promise<{ status: number | null; output: string }>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, output }));
  });
}

/** A TCP listener standing in for a Postgres server: records connections, then hangs up. */
async function fakeDatabase() {
  let connections = 0;
  const server = createServer((socket) => {
    connections++;
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `postgres://u:p@127.0.0.1:${port}/app`,
    connections: () => connections,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** What the app sees: Next's own loader, as `next dev` calls it, in the scratch project. */
async function appEnv(env: NodeJS.ProcessEnv): Promise<Record<string, string | null>> {
  const code = `require(${JSON.stringify(nextEnv)}).loadEnvConfig(process.cwd(), true);
    console.log(JSON.stringify(Object.fromEntries(${JSON.stringify(DB_VARS)}.map((k) => [k, process.env[k] ?? null]))));`;
  const r = await run(["-e", code], env);
  expect(r.status, r.output).toBe(0);
  return JSON.parse(r.output);
}

async function migratedTables(dataDir: string) {
  if (!existsSync(path.join(projectDir, dataDir))) return 0;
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

describe("pnpm db:migrate resolves the database the app would use", () => {
  it("PGLITE_DATA_DIR in both .env and .env.local: .env.local wins, as in Next", async () => {
    scratchProject({
      ".env": "PGLITE_DATA_DIR=./base-db\n",
      ".env.local": "PGLITE_DATA_DIR=./local-db\n",
    });
    const env = shell();
    expect((await appEnv(env)).PGLITE_DATA_DIR).toBe("./local-db");

    const r = await dbMigrate(env);
    expect(r.status, r.output).toBe(0);
    expect(await migratedTables("local-db")).toBe(1);
    expect(existsSync(path.join(projectDir, "base-db"))).toBe(false);
    expect(existsSync(path.join(projectDir, ".pglite"))).toBe(false);
  }, 90_000);

  it("DATABASE_URL in both .env and .env.local: .env.local wins, as in Next", async () => {
    const [base, local] = [await fakeDatabase(), await fakeDatabase()];
    try {
      scratchProject({
        ".env": `DATABASE_URL=${base.url}\n`,
        ".env.local": `DATABASE_URL=${local.url}\n`,
      });
      const env = shell();
      expect((await appEnv(env)).DATABASE_URL).toBe(local.url);

      // The fake servers hang up, so the migration fails; what matters is
      // which one the CLI dialed.
      const r = await dbMigrate(env);
      expect(r.status, r.output).not.toBe(0);
      expect({ base: base.connections(), local: local.connections() > 0 }).toEqual({
        base: 0,
        local: true,
      });
    } finally {
      await Promise.all([base.close(), local.close()]);
    }
  }, 90_000);

  it("DATABASE_URL_UNPOOLED beside DATABASE_URL: migrates over the direct one", async () => {
    const [pooled, direct] = [await fakeDatabase(), await fakeDatabase()];
    try {
      scratchProject({
        ".env.local": `DATABASE_URL=${pooled.url}\nDATABASE_URL_UNPOOLED=${direct.url}\n`,
      });
      const r = await dbMigrate(shell());
      expect(r.status, r.output).not.toBe(0);
      expect({ pooled: pooled.connections(), direct: direct.connections() > 0 }).toEqual({
        pooled: 0,
        direct: true,
      });
    } finally {
      await Promise.all([pooled.close(), direct.close()]);
    }
  }, 90_000);

  it("DATABASE_URL_UNPOOLED without DATABASE_URL: migrates the local PGlite, as the app uses", async () => {
    const direct = await fakeDatabase();
    try {
      scratchProject({
        ".env.local": `DATABASE_URL_UNPOOLED=${direct.url}\nPGLITE_DATA_DIR=./local-db\n`,
      });
      const r = await dbMigrate(shell());
      expect(r.status, r.output).toBe(0);
      expect(await migratedTables("local-db")).toBe(1);
      expect(direct.connections()).toBe(0);
    } finally {
      await direct.close();
    }
  }, 90_000);

  it("PGLITE_DATA_DIR only in .env.local is used, not ./.pglite", async () => {
    scratchProject({ ".env.local": "PGLITE_DATA_DIR=./local-db\n" });
    const r = await dbMigrate(shell());
    expect(r.status, r.output).toBe(0);
    expect(await migratedTables("local-db")).toBe(1);
    expect(existsSync(path.join(projectDir, ".pglite"))).toBe(false);
  }, 90_000);

  it("a shell value overrides every .env* file, as in Next", async () => {
    scratchProject({
      ".env": "PGLITE_DATA_DIR=./base-db\n",
      ".env.local": "PGLITE_DATA_DIR=./local-db\n",
    });
    const env = shell({ PGLITE_DATA_DIR: "./from-shell" });
    expect((await appEnv(env)).PGLITE_DATA_DIR).toBe("./from-shell");

    const r = await dbMigrate(env);
    expect(r.status, r.output).toBe(0);
    expect(await migratedTables("from-shell")).toBe(1);
    expect(existsSync(path.join(projectDir, "base-db"))).toBe(false);
    expect(existsSync(path.join(projectDir, "local-db"))).toBe(false);
  }, 90_000);

  it("bare drizzle-kit (which loads .env first) refuses to run instead of picking a database", async () => {
    scratchProject({
      ".env": "PGLITE_DATA_DIR=./base-db\n",
      ".env.local": "PGLITE_DATA_DIR=./local-db\n",
    });
    const r = await run([drizzleKitBin, "migrate", "--config", config], shell());
    expect(r.status).not.toBe(0);
    expect(r.output).toContain("scripts/drizzle-kit.mjs");
    expect(existsSync(path.join(projectDir, "base-db"))).toBe(false);
  }, 90_000);
});
