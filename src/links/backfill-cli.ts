import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { parseEnv } from "node:util";
import { sql, type SQL } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { neonPoolConfig, type Db } from "@/db";
import { MIGRATIONS_FOLDER } from "@/db/client";
import {
  APP_SCHEMA,
  backfillPreviews,
  formatReport,
  pinAppSchema,
  type BackfillOptions,
} from "./backfill";

// Entry for `pnpm backfill:previews` (scripts/backfill-previews.mjs runs this under tsx). Picks
// the database before opening anything, opens it as it is (never migrating it), asks the server
// which database, role and schema it reached, checks its schema is this checkout's, then runs the
// backfill and prints its report. Prints wish ids, hosts, field names, the database and role names
// and a short fingerprint of the server's answer, never a full link, a title, a connection string,
// a path or an error message (a driver's message can name the database host).

export const USAGE = "Usage: pnpm backfill:previews [--production] [--apply] [--from <position>]";

type Env = Readonly<Record<string, string | undefined>>;

export type EnvFile = { name: string; env: Env };

/**
 * A Postgres database: DATABASE_URL as written (checked by checkPostgresUrl), opened exactly as the
 * app opens it. Holds a password: never print it.
 */
export type PostgresTarget = { driver: "postgres"; source: string; url: string };

export type Target = PostgresTarget | { driver: "pglite"; dataDir: string };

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
 * the environment `pnpm dev` uses: its DATABASE_URL, which must then name this computer (a
 * DATABASE_URL left pointing at a remote database is not a way past --production's checks), or
 * the local PGlite database. A Postgres target must be one explicit URL (see checkPostgresUrl),
 * with no libpq variable in the environment that could pick another host, port, database or user.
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
    return postgresTarget(url, PRODUCTION_ENV_FILE, [shellEnv, loaded.env]);
  }
  if (loaded.env.DATABASE_URL) {
    const target = postgresTarget(loaded.env.DATABASE_URL, "DATABASE_URL", [shellEnv, loaded.env]);
    if (!LOCAL_HOSTS.has(new URL(target.url).hostname.toLowerCase())) {
      throw new Refusal(
        "DATABASE_URL names a database that isn't on this computer (only localhost, 127.0.0.1 " +
          "and ::1 count). For production, run with --production (see docs/deploy.md); otherwise " +
          "point DATABASE_URL at a local database. Nothing was opened.",
      );
    }
    return target;
  }
  return { driver: "pglite", dataDir: path.resolve(root, loaded.env.PGLITE_DATA_DIR || ".pglite") };
}

/** The hosts a DATABASE_URL may name without --production, as URL.hostname writes them. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function postgresTarget(url: string, source: string, envs: Env[]): PostgresTarget {
  for (const env of envs) {
    const name = libpqVariable(env);
    if (name) {
      throw new Refusal(
        `${name} is set. Postgres clients read it to pick or change the database, so this script ` +
          "won't run with it: unset it (in the shell and the environment files) and run again.",
      );
    }
  }
  checkPostgresUrl(url);
  return { driver: "postgres", source, url };
}

export function libpqVariable(env: Env): string | null {
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && /^PG/i.test(name) && !/^PGLITE_/i.test(name)) return name;
  }
  return null;
}

const SSL_MODES = new Set(["disable", "prefer", "require", "verify-ca", "verify-full"]);
const CHANNEL_BINDING = new Set(["disable", "prefer", "require"]);

/**
 * Refuses, with a message that names no part of it, a DATABASE_URL that isn't written out in full:
 * a `postgres://` or `postgresql://` URL with a user name, a host and a database name. No `$` (a
 * variable reference some loaders expand and others don't), no whitespace, no fragment, and no
 * query parameter but `sslmode` and `channel_binding` (a `host`, `port` or `options` parameter
 * would override the URL's own). Without a user name pg would log in as the OS user. This only
 * refuses what's unclear: the CLI connects with the string exactly as the app does, then asks the
 * server what it reached (identifyServer).
 */
export function checkPostgresUrl(value: string): void {
  const refuse = (why: string): never => {
    throw new Refusal(
      `DATABASE_URL ${why}. It must be a postgres:// URL with a user name, a host and a ` +
        "database name, written out in full. Nothing was opened.",
    );
  };
  if (value.includes("$")) {
    refuse("contains `$` (a variable reference). Write the value out; a `$` in a password is %24");
  }
  if (/[\s\x00-\x1f\x7f]/.test(value)) refuse("contains whitespace or a control character");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return refuse("isn't a well-formed URL (check the port)");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    refuse("isn't a postgres:// or postgresql:// URL");
  }
  if (url.hash) refuse("has a #fragment");

  const bracketed = /^\[[0-9a-f:.]+\]$/i.test(url.hostname);
  if (!bracketed && !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(url.hostname)) {
    refuse("has no host, or one that isn't a plain host name or address");
  }
  if (url.port === "0") refuse("has a port out of range");

  const checkEncoding = (part: string, what: string) => {
    try {
      decodeURIComponent(part);
    } catch {
      refuse(`has a badly encoded ${what}`);
    }
  };
  const segment = /^\/([^/]+)$/.exec(url.pathname);
  if (!segment) return refuse("has no database name (or more than one path segment)");
  checkEncoding(segment[1], "database name");
  if (!url.username) refuse("has no user name");
  checkEncoding(url.username, "user name");
  checkEncoding(url.password, "password");

  const seen = new Set<string>();
  for (const [key, setting] of url.searchParams) {
    if (seen.has(key)) refuse("repeats a query parameter");
    seen.add(key);
    // The app's own pg client ignores channel_binding too: accepted so Neon's URL works as given.
    const known =
      (key === "sslmode" && SSL_MODES.has(setting)) ||
      (key === "channel_binding" && CHANNEL_BINDING.has(setting));
    if (!known) {
      refuse(
        "has a query parameter other than sslmode or channel_binding, or a value they don't take",
      );
    }
  }
}

/** The server's own answer to what the CLI reached. Names and a hash, nothing secret. */
export type ServerIdentity = {
  database: string;
  role: string;
  schema: string;
  /** Neon's branch id (`neon.branch_id`), or null on a server that doesn't set one. */
  branch: string | null;
  fingerprint: string;
};

async function rows<T>(db: Pick<Db, "execute">, query: SQL): Promise<T[]> {
  return ((await db.execute(query)) as unknown as { rows: T[] }).rows;
}

/**
 * Asks the server which cluster, database, role and schema this connection reached, in a
 * transaction pinned as the backfill's are, and fingerprints the answer: a short hash of the
 * cluster's system identifier (or, where the role may not read it, the server's address and port),
 * the database's name and oid, the role, the pinned search_path and the oid of the `items` table it
 * resolves to. A dry run and an apply print one fingerprint only if they reached the same database
 * as the same role and read the same table.
 *
 * A Neon branch inherits all of that from its parent (Neon's control file keeps the parent's system
 * identifier), so two writable branches, a Vercel preview's and production, would print one
 * fingerprint. Neon's compute writes its project and branch ids into the server's settings
 * (`neon.project_id`, `neon.branch_id`): where they're set they join the key, and the branch id is
 * printed. A server without them (vanilla Postgres, PGlite) keeps the key it had before.
 */
export async function identifyServer(db: Db): Promise<ServerIdentity> {
  const [session] = await db.transaction(async (tx) => {
    await pinAppSchema(tx);
    return rows<{
      database: string;
      role: string;
      search_path: string;
      database_oid: string;
      items_oid: string | null;
      neon_project: string | null;
      neon_branch: string | null;
    }>(
      tx,
      sql`select current_database() as database, current_user as role,
        current_setting('search_path') as search_path,
        (select oid::text from pg_database where datname = current_database()) as database_oid,
        to_regclass('items')::oid::text as items_oid,
        current_setting('neon.project_id', true) as neon_project,
        current_setting('neon.branch_id', true) as neon_branch`,
    );
  });
  // Unset, the setting reads as null; set once in a session and reset, as ''. Both mean absent.
  const project = session.neon_project || null;
  const branch = session.neon_branch || null;
  let cluster: string;
  try {
    const [row] = await rows<{ id: string }>(
      db,
      sql`select system_identifier::text as id from pg_control_system()`,
    );
    cluster = `system ${row.id}`;
  } catch {
    const [row] = await rows<{ addr: string | null; port: number | null }>(
      db,
      sql`select host(inet_server_addr()) as addr, inet_server_port() as port`,
    );
    cluster = `address ${row.addr} ${row.port}`;
  }
  const key = JSON.stringify([
    cluster,
    session.database_oid,
    session.database,
    session.role,
    session.search_path,
    session.items_oid,
    ...(project || branch ? [["neon", project, branch]] : []),
  ]);
  return {
    database: session.database,
    role: session.role,
    schema: session.search_path,
    branch,
    fingerprint: createHash("sha256").update(key).digest("hex").slice(0, 10),
  };
}

/** A short, non-secret name for a PGlite data directory: the same directory, the same name. */
export function pgliteFingerprint(dataDir: string): string {
  const key = `pglite:${existsSync(dataDir) ? realpathSync.native(dataDir) : dataDir}`;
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
    const [row] = await rows<{ created_at: string | number }>(
      db,
      sql`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 1`,
    );
    applied = row ? Number(row.created_at) : null;
  } catch {
    applied = null;
  }
  if (applied === expected.folderMillis) {
    const [table] = await rows<{ found: boolean }>(
      db,
      sql`select to_regclass(${`${APP_SCHEMA}.items`}) is not null as found`,
    );
    if (table?.found) return expectedTag;
    throw new Refusal(
      `The database has no ${APP_SCHEMA}.items table, where the app keeps wishes. ` +
        "Nothing was written.",
    );
  }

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
    target.driver === "postgres"
      ? `Database: Postgres from ${target.source}`
      : `Database: local PGlite (fingerprint ${pgliteFingerprint(target.dataDir)})`,
  );

  let db: Db | undefined;
  try {
    db = await deps.openDb(target);
    if (target.driver === "postgres") {
      const server = await identifyServer(db);
      deps.log(
        `Connected: database ${JSON.stringify(server.database)} as role ` +
          `${JSON.stringify(server.role)}, schema ${server.schema}` +
          (server.branch ? `, Neon branch ${JSON.stringify(server.branch)}` : "") +
          ` (fingerprint ${server.fingerprint})`,
      );
    }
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
    // The app's own pool settings and connection-string parsing (src/db/index.ts), so DATABASE_URL
    // reaches what the app reaches, as the same user. identifyServer then asks the server what.
    const pool = new Pool({ ...neonPoolConfig(target.url), max: 2 });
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
