import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { parseEnv } from "node:util";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { Db } from "@/db";
import { MIGRATIONS_FOLDER } from "@/db/client";
import { backfillPreviews, formatReport, type BackfillOptions } from "./backfill";

// Entry for `pnpm backfill:previews` (scripts/backfill-previews.mjs runs this under tsx). Picks
// the database before opening anything, opens it as it is (never migrating it), checks its schema
// is this checkout's, then runs the backfill and prints its report. Prints wish ids, hosts, field
// names and a short fingerprint of the database, never a full link, a title, a connection string,
// a path or an error message (a driver's message can name the database host).

export const USAGE = "Usage: pnpm backfill:previews [--production] [--apply] [--from <position>]";

type Env = Readonly<Record<string, string | undefined>>;

/** An environment file as Next's loader read it: its name and the values it set. */
export type EnvFile = { name: string; env: Env };

export type Target =
  { driver: "postgres"; url: string; source: string } | { driver: "pglite"; dataDir: string };

export type CliDeps = {
  argv: string[];
  /** The environment as the shell passed it, before any environment file loads. */
  env: Env;
  /**
   * Loads the environment files as Next would (`production`: as a production server) and returns
   * them with the environment they combine into, the shell's values winning.
   */
  loadEnv: (production: boolean) => { files: EnvFile[]; env: Env };
  /** Opens `target` as it is: no migrations. */
  openDb: (target: Target) => Promise<Db>;
  closeDb: (db: Db) => Promise<void>;
  lookup: BackfillOptions["lookup"];
  log: (line: string) => void;
  /** Where this checkout's migrations are. */
  migrationsFolder?: string;
  /** Resolves relative paths in PGLITE_DATA_DIR. */
  root?: string;
  delayMs?: number;
  perHostLimit?: number;
};

/** A refusal whose message is safe to print as it is. */
export class Refusal extends Error {}

type Args = { apply: boolean; production: boolean; from?: number };

function parseArgs(argv: string[]): Args | null {
  const args: Args = { apply: false, production: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") args.apply = true;
    else if (arg === "--production") args.production = true;
    else if (arg === "--from" && /^[1-9]\d{0,14}$/.test(argv[i + 1] ?? "")) {
      args.from = Number(argv[++i]);
    } else return null;
  }
  return args;
}

/** The variable that marks a test or CI run, if any: those never open an app database. */
export function testRunMarker(env: Env): string | null {
  const ci = env.CI?.trim().toLowerCase();
  if (ci && ci !== "0" && ci !== "false") return "CI";
  if (env.NODE_ENV === "test") return "NODE_ENV=test";
  if (env.TEST_POSTGRES_URL) return "TEST_POSTGRES_URL";
  return null;
}

export const PRODUCTION_ENV_FILE = ".env.production.local";

/**
 * The database to open. With `production`, only `.env.production.local`'s DATABASE_URL, and only
 * when the shell doesn't carry a different one (which would otherwise win, silently). Without it,
 * the environment `pnpm dev` uses: its DATABASE_URL, or the local PGlite database.
 */
export function resolveTarget(
  production: boolean,
  shellEnv: Env,
  loaded: { files: EnvFile[]; env: Env },
  root: string,
): Target {
  if (production) {
    const file = loaded.files.find((f) => f.name === PRODUCTION_ENV_FILE);
    const url = file?.env.DATABASE_URL;
    if (!url) {
      throw new Refusal(
        `--production needs DATABASE_URL in ${PRODUCTION_ENV_FILE} (see docs/deploy.md, Backfill link details).`,
      );
    }
    if (shellEnv.DATABASE_URL && shellEnv.DATABASE_URL !== url) {
      throw new Refusal(
        `Your shell sets DATABASE_URL, and it differs from the one in ${PRODUCTION_ENV_FILE}. ` +
          "Unset it in this shell (or make the two match) and run again.",
      );
    }
    return { driver: "postgres", url, source: PRODUCTION_ENV_FILE };
  }
  if (loaded.env.DATABASE_URL) {
    return { driver: "postgres", url: loaded.env.DATABASE_URL, source: "DATABASE_URL" };
  }
  return { driver: "pglite", dataDir: path.resolve(root, loaded.env.PGLITE_DATA_DIR || ".pglite") };
}

/**
 * A short, non-secret name for the database: the same database gives the same fingerprint, so a
 * dry run and an apply can be checked against each other. A hash of host, port and database name
 * for Postgres (no user, no password), of the data directory for PGlite.
 */
export function fingerprint(target: Target): string {
  let key: string;
  if (target.driver === "pglite") {
    key = `pglite:${existsSync(target.dataDir) ? realpathSync.native(target.dataDir) : target.dataDir}`;
  } else {
    try {
      const url = new URL(target.url);
      key = `postgres:${url.hostname.toLowerCase()}:${url.port || "5432"}/${url.pathname.slice(1)}`;
    } catch {
      key = `postgres:${target.url}`;
    }
  }
  return createHash("sha256").update(key).digest("hex").slice(0, 10);
}

/**
 * Refuses a database whose newest applied migration isn't this checkout's newest: an older one
 * would need migrating first (which this script never does), a newer one is ahead of this code.
 * Reads only. Returns the migration's tag.
 */
export async function checkSchema(db: Db, migrationsFolder: string): Promise<string> {
  const migrations = readMigrationFiles({ migrationsFolder });
  const journal = readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8");
  const tags = (JSON.parse(journal) as { entries: { tag: string }[] }).entries.map((e) => e.tag);
  const expected = migrations.at(-1)!;
  const expectedTag = tags.at(-1)!;

  let applied: number | null = null;
  try {
    const result = await db.execute(
      sql`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 1`,
    );
    const [row] = (result as unknown as { rows: { created_at: string | number }[] }).rows;
    applied = row ? Number(row.created_at) : null;
  } catch {
    applied = null;
  }
  if (applied === expected.folderMillis) return expectedTag;

  const at = migrations.findIndex((m) => m.folderMillis === applied);
  const where =
    applied === null
      ? "has no migrations recorded"
      : at >= 0
        ? `is at migration ${tags[at]}`
        : applied > expected.folderMillis
          ? "is at a migration newer than this checkout"
          : "is at a migration this checkout doesn't know";
  throw new Refusal(
    `The database ${where}; this checkout expects ${expectedTag}. ` +
      "Bring the database and this checkout to the same migration first. Nothing was written.",
  );
}

/** Runs the backfill and prints its report. The exit code: 0 done, 1 failed, 2 refused. */
export async function runBackfillCli(deps: CliDeps): Promise<number> {
  const args = parseArgs(deps.argv);
  if (!args) {
    deps.log(`Unknown or incomplete arguments. ${USAGE}`);
    return 2;
  }
  const marker = testRunMarker(deps.env);
  if (marker) {
    deps.log(`Refusing to run under ${marker}: tests and CI never open an app database.`);
    return 2;
  }

  let target: Target;
  try {
    const loaded = deps.loadEnv(args.production);
    deps.log(`Environment files: ${loaded.files.map((f) => f.name).join(", ") || "none"}`);
    const loadedMarker = testRunMarker(loaded.env);
    if (loadedMarker) throw new Refusal(`Refusing to run under ${loadedMarker} (set by a file).`);
    target = resolveTarget(args.production, deps.env, loaded, deps.root ?? process.cwd());
  } catch (error) {
    deps.log(error instanceof Refusal ? error.message : `Backfill stopped: ${describe(error)}.`);
    return 2;
  }
  deps.log(
    `Database: ${target.driver === "postgres" ? `Postgres from ${target.source}` : "local PGlite"}` +
      ` (fingerprint ${fingerprint(target)})`,
  );

  let db: Db | undefined;
  try {
    db = await deps.openDb(target);
    const tag = await checkSchema(db, deps.migrationsFolder ?? MIGRATIONS_FOLDER);
    deps.log(`Schema: ${tag}, this checkout's latest`);
    const report = await backfillPreviews(db, {
      apply: args.apply,
      lookup: deps.lookup,
      delayMs: deps.delayMs,
      perHostLimit: deps.perHostLimit,
      from: args.from,
    });
    deps.log("");
    for (const line of formatReport(report)) deps.log(line);
    return 0;
  } catch (error) {
    if (error instanceof Refusal) {
      deps.log(error.message);
      return 2;
    }
    deps.log(`Backfill stopped: ${describe(error)}. Anything already applied stays applied.`);
    return 1;
  } finally {
    if (db) await deps.closeDb(db).catch(() => {});
  }
}

/** The error's kind and code, never its message. */
function describe(error: unknown): string {
  const seen = (error as { cause?: unknown })?.cause ?? error;
  const name = seen instanceof Error ? seen.name : typeof seen;
  const code = (seen as { code?: unknown })?.code;
  return typeof code === "string" && /^[\w-]{1,16}$/.test(code) ? `${name} (code ${code})` : name;
}

/**
 * Opens the database as it stands. Unlike the app's getDb, which migrates PGlite on open, this
 * never changes the schema, and it won't create a PGlite database that isn't there.
 */
export async function openExistingDb(target: Target): Promise<Db> {
  if (target.driver === "postgres") {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({
      connectionString: target.url,
      max: 2,
      connectionTimeoutMillis: 10_000,
    });
    // An idle client dropped by the server: the next query fails with its code instead.
    pool.on("error", () => {});
    return drizzle({ client: pool });
  }
  if (!existsSync(path.join(target.dataDir, "PG_VERSION"))) {
    throw new Refusal("No local PGlite database found. Nothing was opened or created.");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  return drizzle({ client: new PGlite(target.dataDir) }) as unknown as Db;
}

type Closable = { close?: () => Promise<void>; end?: () => Promise<void> };

export async function closeDb(db: Db): Promise<void> {
  const client = (db as unknown as { $client?: Closable }).$client;
  await (client?.close?.() ?? client?.end?.());
}

/**
 * Loads `root`'s environment files with Next's own loader (into process.env, the shell's values
 * winning), as `production` a production server would, so .env.production.local wins over
 * .env.local. Each file's values are its own text, parsed: the loader's per-file `env` expands
 * against process.env, so a shell DATABASE_URL would show up there as the file's.
 */
export function loadEnvFiles(root: string, production: boolean): ReturnType<CliDeps["loadEnv"]> {
  const { loadEnvConfig } = createRequire(import.meta.url)(
    "@next/env",
  ) as typeof import("@next/env");
  // Silent: the loader prints file paths. Reloaded, so each call reads the files as they are.
  const { loadedEnvFiles, combinedEnv } = loadEnvConfig(
    root,
    !production,
    { info: () => {}, error: () => {} },
    true,
  );
  return {
    files: loadedEnvFiles.map((file) => ({
      name: path.basename(file.path),
      env: parseEnv(file.contents),
    })),
    env: combinedEnv,
  };
}

async function main() {
  const { previewUrl } = await import("./preview");
  const root = process.cwd();
  const code = await runBackfillCli({
    argv: process.argv.slice(2),
    env: { ...process.env },
    loadEnv: (production) => loadEnvFiles(root, production),
    openDb: openExistingDb,
    closeDb,
    // Every SSRF guard and limit as built: no fixture seams, whatever the environment says.
    lookup: (url) => previewUrl(url),
    log: (line) => console.log(line),
    root,
  });
  process.exit(code);
}

if (process.env.BACKFILL_PREVIEWS_CLI === "1") void main();
