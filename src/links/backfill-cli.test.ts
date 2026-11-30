// `pnpm backfill:previews` (#98): which database the CLI opens, and how. Fixes from the #100
// review: a conflicting shell DATABASE_URL, a test or CI run, and an older schema are all refused
// before anything is written, and the database is opened as it is, never migrated.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { MIGRATIONS_FOLDER } from "@/db/client";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import {
  closeDb,
  fingerprint,
  loadEnvFiles,
  openExistingDb,
  runBackfillCli,
  type CliDeps,
  type EnvFile,
} from "./backfill-cli";
import {
  allWishes,
  fixtureLookup,
  LEGACY_NEXT_MIGRATION,
  LEGACY_SEED_SQL,
  legacyState,
  migrationsBefore,
  openShop,
  seedFamily,
  seedWish,
  type Shop,
} from "./test-backfill-shop";

const FILE_URL = "postgres://owner:file-secret@ep-file.db.example.test/neondb";
const SHELL_URL = "postgres://owner:shell-secret@ep-shell.db.example.test/neondb";
const SECRETS = ["file-secret", "shell-secret", "ep-file", "ep-shell", FILE_URL, SHELL_URL];

let scratch: string;
let memDb: PgliteDb;
beforeAll(async () => {
  scratch = mkdtempSync(path.join(tmpdir(), "gift-backfill-cli-"));
  memDb = await createTestDb();
}, 30_000);
afterAll(async () => {
  await memDb?.$client.close();
  rmSync(scratch, { recursive: true, force: true });
});

async function cli(
  argv: string[],
  {
    env = {},
    files = [],
    openDb = async () => memDb as unknown as Db,
    loadEnv,
  }: {
    env?: Record<string, string | undefined>;
    files?: EnvFile[];
    openDb?: CliDeps["openDb"];
    loadEnv?: CliDeps["loadEnv"];
  } = {},
) {
  const lines: string[] = [];
  const open = vi.fn(openDb);
  const load = vi.fn(
    loadEnv ??
      (() => ({
        files,
        // Next's loader: the shell wins over the files, earlier files over later ones.
        env: Object.assign({}, ...[...files].reverse().map((f) => f.env), env),
      })),
  );
  const code = await runBackfillCli({
    argv,
    env,
    loadEnv: load,
    openDb: open,
    closeDb: async () => {},
    lookup: fixtureLookup,
    log: (line) => lines.push(line),
    root: scratch,
    delayMs: 0,
  });
  return { code, out: lines.join("\n"), open, load };
}

const productionFile = (env: Record<string, string>): EnvFile => ({
  name: ".env.production.local",
  env,
});

describe("--production picks .env.production.local's database, or refuses", () => {
  it("refuses a shell DATABASE_URL that differs from the file's, before opening anything", async () => {
    const { code, out, open } = await cli(["--production", "--apply"], {
      env: { DATABASE_URL: SHELL_URL },
      files: [productionFile({ DATABASE_URL: FILE_URL })],
    });
    expect(code).toBe(2);
    expect(open).not.toHaveBeenCalled();
    expect(out).toContain("DATABASE_URL");
    expect(out).toContain(".env.production.local");
    for (const secret of SECRETS) expect(out).not.toContain(secret);
  });

  it("with Next's real loader, still sees the shell and the file disagree", async () => {
    // Next's loader expands each file against process.env, so its per-file values show the
    // shell's DATABASE_URL as the file's. The check must read the file's own text.
    const root = mkdtempSync(path.join(scratch, "env-root-"));
    writeFileSync(path.join(root, ".env.production.local"), `DATABASE_URL="${FILE_URL}"\n`);
    const saved = { ...process.env };
    try {
      // Under NODE_ENV=test the loader reads only .env.test files, and the CLI refuses any of these.
      for (const key of ["NODE_ENV", "CI", "TEST_POSTGRES_URL"]) delete process.env[key];
      process.env.DATABASE_URL = SHELL_URL;
      const { code, out, open } = await cli(["--production", "--apply"], {
        env: { DATABASE_URL: SHELL_URL },
        loadEnv: (production) => loadEnvFiles(root, production),
      });
      expect(out).toContain("Environment files: .env.production.local");
      expect(out).toContain("differs from the one in .env.production.local");
      expect(code).toBe(2);
      expect(open).not.toHaveBeenCalled();
      for (const secret of SECRETS) expect(out).not.toContain(secret);

      delete process.env.DATABASE_URL;
      const clean = await cli(["--production"], {
        loadEnv: (production) => loadEnvFiles(root, production),
      });
      expect(clean.code).toBe(0);
      expect(clean.open).toHaveBeenCalledWith(expect.objectContaining({ url: FILE_URL }));
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
    }
  });

  it("opens the file's database when the shell has none or the same one", async () => {
    for (const env of [{}, { DATABASE_URL: FILE_URL }]) {
      const { code, out, open } = await cli(["--production"], {
        env,
        files: [productionFile({ DATABASE_URL: FILE_URL })],
      });
      expect(code).toBe(0);
      expect(open).toHaveBeenCalledWith(expect.objectContaining({ url: FILE_URL }));
      expect(out).toContain("Database: Postgres from .env.production.local");
      for (const secret of SECRETS) expect(out).not.toContain(secret);
    }
  });

  it("refuses when the file has no DATABASE_URL, whatever the shell says", async () => {
    for (const files of [[], [productionFile({ AUTH_SECRET: "x" })]]) {
      const { code, open } = await cli(["--production"], {
        env: { DATABASE_URL: SHELL_URL },
        files,
      });
      expect(code).toBe(2);
      expect(open).not.toHaveBeenCalled();
    }
  });
});

describe("tests and CI never open an app database", () => {
  for (const env of [
    { CI: "1" },
    { CI: "true" },
    { NODE_ENV: "test" },
    { TEST_POSTGRES_URL: "postgres://postgres@localhost:5517/postgres" },
  ]) {
    it(`refuses under ${Object.keys(env)[0]}, before loading or opening anything`, async () => {
      for (const argv of [["--apply"], ["--production", "--apply"], []]) {
        const { code, out, open, load } = await cli(argv, {
          env: { ...env, DATABASE_URL: SHELL_URL },
          files: [productionFile({ DATABASE_URL: SHELL_URL })],
        });
        expect(code).toBe(2);
        expect(out).toContain("Refusing");
        expect(load).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
      }
    });
  }

  it("the script itself refuses an ambient DATABASE_URL under CI", async () => {
    // Port 1 refuses connections: the old script tried it and exited 1 on ECONNREFUSED.
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CI: "1",
      NODE_ENV: "test",
      DATABASE_URL: "postgres://nobody:ambient-secret@127.0.0.1:1/app",
    };
    const { code, out } = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(
        process.execPath,
        [path.join(process.cwd(), "scripts", "backfill-previews.mjs"), "--apply"],
        { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] },
      );
      let out = "";
      child.stdout.on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => (out += chunk));
      child.on("exit", (code) => resolve({ code, out }));
    });
    expect(out).toContain("Refusing to run under CI");
    expect(code).toBe(2);
    expect(out).not.toContain("ambient-secret");
  }, 60_000);
});

describe("the database line", () => {
  it("names local PGlite without its path, with a fingerprint", async () => {
    const dataDir = path.join(scratch, "fingerprint-dir");
    const { out } = await cli([], {
      env: { PGLITE_DATA_DIR: dataDir },
      openDb: async () => {
        throw new Error("not opened");
      },
    });
    expect(out).toContain("Database: local PGlite (fingerprint ");
    expect(out).not.toContain(dataDir);
    expect(out).not.toContain("fingerprint-dir");
  });

  it("the same database gives the same fingerprint, another database another one", () => {
    const fp = (url: string) => fingerprint({ driver: "postgres", url, source: "DATABASE_URL" });
    expect(fp(FILE_URL)).toBe(fp(FILE_URL.replace("file-secret", "rotated")));
    expect(fp(FILE_URL)).not.toBe(fp(SHELL_URL));
    expect(fp(FILE_URL)).not.toBe(fp(FILE_URL.replace("/neondb", "/other")));
    expect(fp(FILE_URL)).toMatch(/^[0-9a-f]{10}$/);
  });

  it("a dry run and an apply against one file print one fingerprint", async () => {
    const files = [productionFile({ DATABASE_URL: FILE_URL })];
    const line = (out: string) => out.split("\n").find((l) => l.startsWith("Database:"));
    const dry = await cli(["--production"], { files });
    const applied = await cli(["--production", "--apply"], { files });
    expect(line(dry.out)).toMatch(/fingerprint [0-9a-f]{10}/);
    expect(line(applied.out)).toBe(line(dry.out));
  });
});

// On-disk PGlite opens take a few seconds each.
describe("the database is opened as it is, never migrated", { timeout: 60_000 }, () => {
  let shop: Shop;
  beforeAll(async () => {
    shop = await openShop();
  });
  afterAll(async () => shop?.close());

  /** A PGlite data directory migrated through `migrationsFolder`, closed. */
  async function pgliteDir(name: string, migrationsFolder: string, seed: (db: Db) => unknown) {
    const dataDir = path.join(scratch, name);
    const client = new PGlite(dataDir);
    const db = drizzle({ client });
    await migrate(db, { migrationsFolder });
    await seed(db as unknown as Db);
    await client.close();
    return dataDir;
  }

  async function inspect<T>(dataDir: string, read: (db: Db) => Promise<T>): Promise<T> {
    const client = new PGlite(dataDir);
    try {
      return await read(drizzle({ client }) as unknown as Db);
    } finally {
      await client.close();
    }
  }

  it("a dry run on a database at an older migration is refused and writes nothing", async () => {
    const dataDir = await pgliteDir(
      "legacy",
      migrationsBefore(LEGACY_NEXT_MIGRATION, scratch),
      (db) => (db as unknown as PgliteDb).$client.exec(LEGACY_SEED_SQL),
    );
    const before = await inspect(dataDir, legacyState);
    expect(before.columns).not.toContainEqual({ column_name: "created_by_member_id" });

    for (const argv of [[], ["--apply"]]) {
      const { code, out } = await cliClosing(argv, dataDir);
      expect(code).toBe(2);
      expect(out).toContain("is at migration 0006_claim_contributors");
      expect(out).toContain("Nothing was written");
      expect(out).not.toContain(dataDir);
    }

    expect(await inspect(dataDir, legacyState)).toEqual(before);
  });

  it("a dry run on a current database reads it and writes nothing", async () => {
    const dataDir = await pgliteDir("current", MIGRATIONS_FOLDER, async (db) => {
      const owner = await seedFamily(db);
      await seedWish(db, owner, { url: shop.url("/full") });
    });
    const snapshot = (db: Db) => Promise.all([legacyState(db), allWishes(db)]);
    const before = await inspect(dataDir, snapshot);

    const { code, out } = await cliClosing([], dataDir);
    expect(code).toBe(0);
    expect(out).toContain("Schema: 0009_items_url_optional");
    expect(out).toContain("would set title, price, picture");

    expect(await inspect(dataDir, snapshot)).toEqual(before);
  });

  it("refuses a missing PGlite directory instead of creating one", async () => {
    const dataDir = path.join(scratch, "nothing-here");
    const { code, out } = await cliClosing([], dataDir);
    expect(code).toBe(2);
    expect(out).toContain("No local PGlite database found");
    expect(existsSync(dataDir)).toBe(false);
  });

  /** The CLI on `dataDir` with the real opener, closing what it opened. */
  async function cliClosing(argv: string[], dataDir: string) {
    const opened: Db[] = [];
    const result = await cli(argv, {
      env: { PGLITE_DATA_DIR: dataDir },
      openDb: async (target) => {
        const db = await openExistingDb(target);
        opened.push(db);
        return db;
      },
    });
    for (const db of opened) await closeDb(db);
    return result;
  }
});
