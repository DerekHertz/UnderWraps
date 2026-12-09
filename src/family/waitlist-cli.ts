import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { MIGRATIONS_FOLDER } from "@/db/client";
import { families } from "@/db/schema";
import {
  checkSchema,
  closeDb,
  identifyServer,
  loadEnvFiles,
  openExistingDb,
  pgliteFingerprint,
  Refusal,
  resolveTarget,
  testRunMarker,
  type CliDeps as BackfillDeps,
  type Target,
} from "@/links/backfill-cli";
import { FAMILY_CAP } from "./cap";
import { approveWaitlisted, listWaitlist, type ApproveResult } from "./waitlist";

// Entry for `pnpm waitlist` (scripts/waitlist.mjs runs this under tsx). Picks and opens the
// database as `pnpm backfill:previews` does (src/links/backfill-cli.ts): local unless
// --production, which reads only .env.production.local; never under a test or CI run; never
// migrating; and it prints the server's own "Connected:" answer before reading or writing. One
// rule more: without --production, a Postgres DATABASE_URL must name this computer. And a
// production approval names the database it means to write: --fingerprint, as --list printed it.

export const USAGE =
  "Usage: pnpm waitlist [--production] (--list | --approve <email> [--fingerprint <fingerprint>])";

export type WaitlistCliDeps = Pick<
  BackfillDeps,
  "argv" | "env" | "loadEnv" | "openDb" | "closeDb" | "log" | "migrationsFolder" | "root"
>;

type Args = { production: boolean } & (
  | { command: "list" }
  /** `fingerprint`: the database the approval is meant for, as --list printed it. */
  | { command: "approve"; email: string; fingerprint?: string }
);

function parseArgs(argv: string[]): Args | null {
  let production = false;
  let command: Args | null = null;
  let fingerprint: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--production") production = true;
    else if (arg === "--list" && !command) command = { production, command: "list" };
    else if (arg === "--approve" && !command && /^[^\s@]+@[^\s@]+$/.test(argv[i + 1] ?? "")) {
      command = { production, command: "approve", email: argv[++i] };
    } else if (
      arg === "--fingerprint" &&
      fingerprint === undefined &&
      /^\w+$/.test(argv[i + 1] ?? "")
    ) {
      fingerprint = argv[++i];
    } else return null;
  }
  if (command?.command === "approve") return { ...command, production, fingerprint };
  return command && fingerprint === undefined ? { ...command, production } : null;
}

const LIST_FIRST =
  "Run `pnpm waitlist --production --list` first, check its Connected: line (database, role, " +
  "Neon branch) is production's, and pass the fingerprint it prints: --fingerprint <fingerprint>.";

const APPROVE_MESSAGES: Record<ApproveResult, string> = {
  approved: "Approved: they can start a family now, whatever the count.",
  "already-approved": "Already approved. Nothing changed.",
  "not-waitlisted": "That user isn't on the waitlist. Nothing changed.",
  "no-user": "No user has that email. Nothing changed.",
  ambiguous: "More than one user has that email (ignoring case). Nothing changed.",
};

function day(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** The hosts a DATABASE_URL may name without --production, as URL.hostname writes them. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `url` already passed checkPostgresUrl in resolveTarget, so it parses. */
function isLocalHost(url: string) {
  return LOCAL_HOSTS.has(new URL(url).hostname.toLowerCase());
}

async function familyCount(db: Db) {
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(families);
  return count;
}

/** Lists or approves, and prints the result. The exit code: 0 done, 1 failed, 2 refused. */
export async function runWaitlistCli(deps: WaitlistCliDeps): Promise<number> {
  const args = parseArgs(deps.argv);
  if (!args) {
    deps.log(`Unknown or incomplete arguments. ${USAGE}`);
    return 2;
  }
  if (args.command === "approve" && args.production && args.fingerprint === undefined) {
    deps.log(`--production --approve needs --fingerprint. ${LIST_FIRST} Nothing was opened.`);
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
    if (!args.production && target.driver === "postgres" && !isLocalHost(target.url)) {
      throw new Refusal(
        "DATABASE_URL names a database that isn't on this computer (only localhost, 127.0.0.1 " +
          "and ::1 count). For production, run with --production (see docs/deploy.md); otherwise " +
          "point DATABASE_URL at a local database. Nothing was opened.",
      );
    }
  } catch (error) {
    deps.log(error instanceof Refusal ? error.message : `Waitlist stopped: ${describe(error)}.`);
    return 2;
  }
  let fingerprint = target.driver === "pglite" ? pgliteFingerprint(target.dataDir) : null;
  deps.log(
    target.driver === "postgres"
      ? `Database: Postgres from ${target.source}`
      : `Database: local PGlite (fingerprint ${fingerprint})`,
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
      fingerprint = server.fingerprint;
    }
    if (
      args.command === "approve" &&
      args.fingerprint !== undefined &&
      args.fingerprint !== fingerprint
    ) {
      throw new Refusal(
        `Refusing to approve: --fingerprint ${args.fingerprint} isn't the connected database's. ` +
          `${LIST_FIRST} Nothing was written.`,
      );
    }
    const tag = await checkSchema(db, deps.migrationsFolder ?? MIGRATIONS_FOLDER);
    deps.log(`Schema: ${tag}, this checkout's latest`);
    deps.log(`Families: ${await familyCount(db)} (cap ${FAMILY_CAP})`);
    deps.log("");
    if (args.command === "approve") {
      const result = await approveWaitlisted(db, args.email);
      deps.log(APPROVE_MESSAGES[result]);
      return result === "approved" || result === "already-approved" ? 0 : 2;
    }
    const rows = await listWaitlist(db);
    const waiting = rows.filter((r) => !r.approvedAt).length;
    deps.log(`Waitlist: ${rows.length} (${waiting} waiting, ${rows.length - waiting} approved)`);
    for (const row of rows) {
      const state = row.approvedAt
        ? `approved ${day(row.approvedAt)}${row.inFamily ? ", in a family" : ""}`
        : row.inFamily
          ? "waiting, joined a family by invite"
          : "waiting";
      deps.log(`${day(row.createdAt)}  ${row.email ?? "(no email)"}  ${state}`);
    }
    return 0;
  } catch (error) {
    if (error instanceof Refusal) {
      deps.log(error.message);
      return 2;
    }
    deps.log(`Waitlist stopped: ${describe(error)}.`);
    return 1;
  } finally {
    if (db) await deps.closeDb(db).catch(() => {});
  }
}

/** The error's kind and code, never its message (a driver's message can name the database host). */
function describe(error: unknown): string {
  const seen = (error as { cause?: unknown })?.cause ?? error;
  const name = seen instanceof Error ? seen.name : typeof seen;
  const code = (seen as { code?: unknown })?.code;
  return typeof code === "string" && /^[\w-]{1,16}$/.test(code) ? `${name} (code ${code})` : name;
}

async function main() {
  const root = process.cwd();
  const code = await runWaitlistCli({
    argv: process.argv.slice(2),
    env: { ...process.env },
    loadEnv: (production) => loadEnvFiles(root, production),
    openDb: openExistingDb,
    closeDb,
    log: (line) => console.log(line),
    root,
  });
  process.exit(code);
}

if (process.env.WAITLIST_CLI === "1") void main();
