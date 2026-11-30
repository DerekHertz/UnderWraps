import type { Db } from "@/db";
import { backfillPreviews, formatReport, type BackfillOptions } from "./backfill";

// Entry for `pnpm backfill:previews` (scripts/backfill-previews.mjs loads the environment and runs
// this under tsx). Prints wish ids, hosts and field names, never a full link, a title, a
// connection string or an error message (a driver's message can name the database host).

export const USAGE = "Usage: pnpm backfill:previews [--production] [--apply]";

export type CliDeps = {
  argv: string[];
  env: Readonly<Record<string, string | undefined>>;
  openDb: () => Promise<Db>;
  closeDb: (db: Db) => Promise<void>;
  lookup: BackfillOptions["lookup"];
  log: (line: string) => void;
  delayMs?: number;
  perHostLimit?: number;
};

/** Runs the backfill and prints its report. The exit code: 0 done, 1 failed, 2 bad arguments. */
export async function runBackfillCli(deps: CliDeps): Promise<number> {
  const unknown = deps.argv.filter((arg) => arg !== "--apply" && arg !== "--production");
  if (unknown.length > 0) {
    deps.log(`Unknown argument${unknown.length > 1 ? "s" : ""}. ${USAGE}`);
    return 2;
  }
  const apply = deps.argv.includes("--apply");
  if (deps.argv.includes("--production") && !deps.env.DATABASE_URL) {
    deps.log("--production needs DATABASE_URL (see docs/deploy.md, Backfill link details).");
    return 2;
  }
  deps.log(
    deps.env.DATABASE_URL
      ? "Database: Postgres at DATABASE_URL"
      : `Database: local PGlite at ${deps.env.PGLITE_DATA_DIR ?? "(in memory)"}`,
  );

  let db: Db | undefined;
  try {
    db = await deps.openDb();
    const report = await backfillPreviews(db, {
      apply,
      lookup: deps.lookup,
      delayMs: deps.delayMs,
      perHostLimit: deps.perHostLimit,
    });
    for (const line of formatReport(report)) deps.log(line);
    return 0;
  } catch (error) {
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

type Closable = { close?: () => Promise<void>; end?: () => Promise<void> };

async function main() {
  const { getDb } = await import("@/db");
  const { previewUrl } = await import("./preview");
  const code = await runBackfillCli({
    argv: process.argv.slice(2),
    env: process.env,
    openDb: getDb,
    closeDb: async (db) => {
      const client = (db as unknown as { $client?: Closable }).$client;
      await (client?.close?.() ?? client?.end?.());
    },
    // Every SSRF guard and limit as built: no fixture seams, whatever the environment says.
    lookup: (url) => previewUrl(url),
    log: (line) => console.log(line),
  });
  process.exit(code);
}

if (process.env.BACKFILL_PREVIEWS_CLI === "1") void main();
