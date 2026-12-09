// `pnpm backfill:previews` (#98): which database the CLI opens, and how. Fixes from the #100
// review: a conflicting shell DATABASE_URL, a test or CI run, and an older schema are all refused
// before anything is written, and the database is opened as it is, never migrated.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { MIGRATIONS_FOLDER } from "@/db/client";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import {
  closeDb,
  identifyServer,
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
const FILE_TARGET = { driver: "postgres", url: FILE_URL };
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

/**
 * Takes the test runner's own markers out of process.env, for tests that use Next's real loader:
 * under NODE_ENV=test it reads only .env.test files, and the CLI refuses CI, TEST_POSTGRES_URL and
 * any PG* variable. The caller restores process.env.
 */
function clearRunnerEnv() {
  for (const key of Object.keys(process.env)) {
    if (["NODE_ENV", "CI", "TEST_POSTGRES_URL"].includes(key) || /^PG(?!LITE_)/i.test(key)) {
      delete process.env[key];
    }
  }
}

/** `fn` with process.env as clearRunnerEnv leaves it, restored afterwards. */
async function withRunnerEnvCleared<T>(fn: () => Promise<T>): Promise<T> {
  const saved = { ...process.env };
  try {
    clearRunnerEnv();
    return await fn();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}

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
      clearRunnerEnv();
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
      expect(clean.open).toHaveBeenCalledWith(expect.objectContaining(FILE_TARGET));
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
      expect(open).toHaveBeenCalledWith(expect.objectContaining(FILE_TARGET));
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

describe("one explicit target, or a refusal before any fingerprint (#100 review, round 2)", () => {
  const refusedUnopened = (result: Awaited<ReturnType<typeof cli>>) => {
    expect(result.code).toBe(2);
    expect(result.open).not.toHaveBeenCalled();
    expect(result.out).not.toContain("fingerprint");
    expect(result.out).not.toContain("Database:");
  };

  it("a URL without a database name is refused, whatever PGDATABASE says", async () => {
    // Codex's probe: the same file, PGDATABASE changed between the dry run and the apply. pg
    // used PGDATABASE, the fingerprint hashed the empty name: two databases, one fingerprint.
    const files = [productionFile({ DATABASE_URL: FILE_URL.replace("/neondb", "/") })];
    for (const PGDATABASE of ["review_one", "review_two", undefined]) {
      const result = await cli(["--production", "--apply"], { env: { PGDATABASE }, files });
      refusedUnopened(result);
      for (const secret of SECRETS) expect(result.out).not.toContain(secret);
    }
    refusedUnopened(
      await cli(["--production"], {
        files: [productionFile({ DATABASE_URL: FILE_URL.replace("/neondb", "") })],
      }),
    );
  });

  it("refuses any libpq variable, from the shell or a file, even with a full URL", async () => {
    for (const name of [
      "PGDATABASE",
      "PGHOST",
      "PGHOSTADDR",
      "PGPORT",
      "PGUSER",
      "PGSERVICE",
      "PGSERVICEFILE",
      "PGOPTIONS",
      "PGSSLMODE",
      "pgdatabase",
    ]) {
      const fromShell = await cli(["--production", "--apply"], {
        env: { [name]: "review_two" },
        files: [productionFile({ DATABASE_URL: FILE_URL })],
      });
      refusedUnopened(fromShell);
      expect(fromShell.out).toContain(`${name} is set`);
      expect(fromShell.out).not.toContain("review_two");

      const fromFile = await cli(["--apply"], {
        files: [{ name: ".env.local", env: { DATABASE_URL: FILE_URL, [name]: "review_two" } }],
      });
      refusedUnopened(fromFile);
    }
    // PGlite reads no PG* variable: those don't stop it.
    const pglite = await cli([], {
      env: { PGDATABASE: "x", PGLITE_DATA_DIR: path.join(scratch, "pg-vars") },
      openDb: async () => {
        throw new Error("not opened");
      },
    });
    expect(pglite.out).toContain("Database: local PGlite");
  });

  it("a malformed URL is refused, and its password never reaches a fingerprint", async () => {
    // Codex's probe: an out-of-range port made the old fingerprint hash the whole string, so the
    // printed digest changed with the password.
    for (const password of ["rotate-one", "rotate-two"]) {
      const result = await cli(["--production"], {
        files: [
          productionFile({
            DATABASE_URL: `postgres://owner:${password}@ep-file.db.example.test:99999/neondb`,
          }),
        ],
      });
      refusedUnopened(result);
      expect(result.out).not.toContain(password);
    }
  });

  it("refuses every other shape that isn't one explicit host and database", async () => {
    for (const url of [
      "postgres://owner:pw@ep-file.db.example.test:port/neondb",
      "postgres://owner:pw@ep-file.db.example.test:0/neondb",
      "postgres://owner:pw@/neondb",
      "postgres:///neondb",
      "postgres://owner:pw@%2Ftmp/neondb",
      "mysql://owner:pw@ep-file.db.example.test/neondb",
      "ep-file.db.example.test/neondb",
      "/var/run/postgresql neondb",
      "postgres://owner:pw@ep-file.db.example.test/neondb/extra",
      "postgres://owner:pw@ep-file.db.example.test/neondb?host=other.example.test",
      "postgres://owner:pw@ep-file.db.example.test/neondb?port=6543",
      "postgres://owner:pw@ep-file.db.example.test/neondb?options=-csearch_path%3Dx",
      "postgres://owner:pw@ep-file.db.example.test/neondb?sslmode=require&sslmode=disable",
      "postgres://owner:pw@ep-file.db.example.test/neondb?sslmode=sometimes",
      "postgres://owner:pw@ep-file.db.example.test/neondb?sslmode=constructor",
      "postgres://owner:pw@ep-file.db.example.test/neondb#frag",
      "postgres://owner:pw@ep-file.db.example.test/%E0%A4%A",
      "postgres://owner:%E0%A4%A@ep-file.db.example.test/neondb",
      " postgres://owner:pw@ep-file.db.example.test/neondb",
      // No user name: pg would log in as the OS user (#100 review, round 3).
      "postgres://ep-file.db.example.test/neondb",
      "postgres://:pw@ep-file.db.example.test/neondb",
    ]) {
      const result = await cli(["--production"], {
        files: [productionFile({ DATABASE_URL: url })],
      });
      refusedUnopened(result);
      expect(result.out).toContain("DATABASE_URL");
      expect(result.out).not.toContain("ep-file");
    }
  });

  it("refuses a `$` in the file's value, which Next would expand and the CLI wouldn't", async () => {
    // Codex's probe, through Next's real loader: DATABASE_URL ending in /$TARGET_DB. Next's app
    // would use review_two; the old CLI opened a database literally named $TARGET_DB.
    for (const text of [
      `TARGET_DB=review_two\nDATABASE_URL="postgres://owner:file-secret@ep-file.db.example.test/$TARGET_DB"\n`,
      `TARGET_DB=review_two\nDATABASE_URL="postgres://owner:file-secret@ep-file.db.example.test/\${TARGET_DB}"\n`,
      `DATABASE_URL="postgres://owner:file$secret@ep-file.db.example.test/neondb"\n`,
    ]) {
      const root = mkdtempSync(path.join(scratch, "env-dollar-"));
      writeFileSync(path.join(root, ".env.production.local"), text);
      const result = await withRunnerEnvCleared(() =>
        cli(["--production", "--apply"], {
          loadEnv: (production) => loadEnvFiles(root, production),
        }),
      );
      refusedUnopened(result);
      expect(result.out).toContain("contains `$`");
      for (const secret of [...SECRETS, "review_two", "TARGET_DB"]) {
        expect(result.out).not.toContain(secret);
      }
    }
  });

  it("opens the URL exactly as written: Neon's own URL, postgresql://, a port, an address", async () => {
    // As the app opens it (src/db/index.ts): the string itself, so pg decodes it the same way.
    for (const url of [
      "postgresql://owner:p%40ss@ep-file.db.example.test/neondb?sslmode=require&channel_binding=require",
      "postgres://owner@EP-FILE.db.example.test:6543/neon%20db?sslmode=disable",
      "postgres://owner@[::1]:5517/app",
      "postgres://owner@127.0.0.1/review%40group",
    ]) {
      const result = await cli(["--production"], {
        files: [productionFile({ DATABASE_URL: url })],
      });
      expect(result.code).toBe(0);
      expect(result.open).toHaveBeenCalledWith({
        driver: "postgres",
        source: ".env.production.local",
        url,
      });
      expect(result.out).toMatch(/fingerprint [0-9a-f]{10}/);
    }
  });
});

describe("without --production, only a database on this computer", () => {
  it("refuses a DATABASE_URL on another host, before opening anything", async () => {
    for (const files of [
      [{ name: ".env.local", env: { DATABASE_URL: FILE_URL } }],
      [{ name: ".env", env: { DATABASE_URL: "postgres://owner@10.0.0.5/app" } }],
    ]) {
      for (const argv of [[], ["--apply"]]) {
        const { code, out, open } = await cli(argv, { files });
        expect(code).toBe(2);
        expect(out).toContain("isn't on this computer");
        expect(out).toContain("--production");
        expect(open).not.toHaveBeenCalled();
        for (const secret of [...SECRETS, "10.0.0.5"]) expect(out).not.toContain(secret);
      }
    }
    const fromShell = await cli([], { env: { DATABASE_URL: SHELL_URL } });
    expect(fromShell.code).toBe(2);
    expect(fromShell.open).not.toHaveBeenCalled();
  });

  it("opens localhost, 127.0.0.1 and ::1 as before", async () => {
    for (const url of [
      "postgres://owner@localhost:5432/app",
      "postgres://owner@LOCALHOST/app",
      "postgres://owner@127.0.0.1:5517/app",
      "postgres://owner@[::1]:5517/app",
    ]) {
      const { code, open } = await cli([], {
        files: [{ name: ".env.local", env: { DATABASE_URL: url } }],
      });
      expect(code, url).toBe(0);
      expect(open).toHaveBeenCalledWith({ driver: "postgres", source: "DATABASE_URL", url });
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

  it("asks the server which database, role and schema it reached", async () => {
    const server = await identifyServer(memDb as unknown as Db);
    expect(server).toEqual({
      database: "postgres",
      role: "postgres",
      schema: "public",
      branch: null,
      fingerprint: expect.stringMatching(/^[0-9a-f]{10}$/),
    });
    expect((await identifyServer(memDb as unknown as Db)).fingerprint).toBe(server.fingerprint);
  });

  describe("Neon branches (#100 review, round 4)", () => {
    const db = () => memDb as unknown as Db;
    const value = async (query: ReturnType<typeof sql>) =>
      ((await db().execute(query)) as unknown as { rows: { v: string }[] }).rows[0].v;
    /** Sets this session's Neon ids, as Neon's compute does in postgresql.conf. */
    const neon = async (project: string, branch: string) => {
      await db().execute(sql`select set_config('neon.project_id', ${project}, false)`);
      await db().execute(sql`select set_config('neon.branch_id', ${branch}, false)`);
    };
    afterAll(async () => {
      await db().execute(sql`reset neon.project_id`);
      await db().execute(sql`reset neon.branch_id`);
    });

    /** The round-3 key, which a server without Neon's settings must keep. */
    async function round3Fingerprint() {
      let cluster: string;
      try {
        cluster = `system ${await value(sql`select system_identifier::text as v from pg_control_system()`)}`;
      } catch {
        const [row] = (
          (await db().execute(
            sql`select host(inet_server_addr()) as addr, inet_server_port() as port`,
          )) as unknown as { rows: { addr: string | null; port: number | null }[] }
        ).rows;
        cluster = `address ${row.addr} ${row.port}`;
      }
      const key = JSON.stringify([
        cluster,
        await value(sql`select oid::text as v from pg_database where datname = current_database()`),
        "postgres",
        "postgres",
        "public",
        await value(sql`select 'public.items'::regclass::oid::text as v`),
      ]);
      return createHash("sha256").update(key).digest("hex").slice(0, 10);
    }

    it("without Neon's settings, the fingerprint is the one round 3 printed", async () => {
      expect(await value(sql`select current_setting('neon.branch_id', true) as v`)).toBeNull();
      const server = await identifyServer(db());
      expect(server.fingerprint).toBe(await round3Fingerprint());
      expect(server.branch).toBeNull();
    });

    it("two branches of one project print two fingerprints; one branch prints one", async () => {
      // Codex's repro: a Neon branch keeps its parent's system identifier and oids, so a preview
      // branch and production printed one fingerprint. Only Neon's branch id tells them apart.
      const vanilla = (await identifyServer(db())).fingerprint;
      await neon("proj-1", "br-production");
      const production = await identifyServer(db());
      await neon("proj-1", "br-preview");
      const preview = await identifyServer(db());
      await neon("proj-1", "br-production");
      const productionAgain = await identifyServer(db());
      await neon("proj-2", "br-production");
      const otherProject = await identifyServer(db());

      expect(preview.fingerprint).not.toBe(production.fingerprint);
      expect(productionAgain.fingerprint).toBe(production.fingerprint);
      expect(otherProject.fingerprint).not.toBe(production.fingerprint);
      expect(production.fingerprint).not.toBe(vanilla);
      expect(production.branch).toBe("br-production");
      expect(preview.branch).toBe("br-preview");

      // Reset, the settings read as '' rather than null: still absent, the vanilla fingerprint.
      await db().execute(sql`reset neon.project_id`);
      await db().execute(sql`reset neon.branch_id`);
      const reset = await identifyServer(db());
      expect(reset.branch).toBeNull();
      expect(reset.fingerprint).toBe(vanilla);
    });

    it("prints the branch id on the Connected line", async () => {
      await neon("proj-1", "br-preview");
      const files = [productionFile({ DATABASE_URL: FILE_URL })];
      const { out } = await cli(["--production"], { files });
      expect(out).toMatch(
        /^Connected: database "postgres" as role "postgres", schema public, Neon branch "br-preview" \(fingerprint [0-9a-f]{10}\)$/m,
      );
      await db().execute(sql`reset neon.project_id`);
      await db().execute(sql`reset neon.branch_id`);
    });
  });

  it("a dry run and an apply against one file print one fingerprint", async () => {
    const files = [productionFile({ DATABASE_URL: FILE_URL })];
    const line = (out: string) => out.split("\n").find((l) => l.startsWith("Connected:"));
    const dry = await cli(["--production"], { files });
    const applied = await cli(["--production", "--apply"], { files });
    expect(line(dry.out)).toMatch(
      /^Connected: database "postgres" as role "postgres", schema public \(fingerprint [0-9a-f]{10}\)$/,
    );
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
    expect(out).toContain("Schema: 0010_waitlist_entries");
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
