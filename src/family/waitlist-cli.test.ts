// `pnpm waitlist` (DER-89) on throwaway PGlite databases: listing, approving, and the same refusals
// as `pnpm backfill:previews`, which picks the database the same way.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { MIGRATIONS_FOLDER } from "@/db/client";
import { users } from "@/db/schema";
import type { EnvFile } from "@/links/backfill-cli";
import { closeDb, openExistingDb } from "@/links/backfill-cli";
import { createFamilyWithOwner, waitlistStatus } from "./store";
import { runWaitlistCli } from "./waitlist-cli";

const SHELL_URL = "postgres://owner:shell-secret@ep-shell.db.example.test/neondb";
const FILE_URL = "postgres://owner:file-secret@ep-file.db.example.test/neondb";

let scratch: string;
beforeAll(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "gift-waitlist-cli-"));
});
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/**
 * A migrated PGlite directory with one family (the cap set to 1 here) and two people who asked
 * past it: Ann and Ben, in that order. Closed, for the CLI to open.
 */
async function waitlistDir(name: string) {
  const dataDir = path.join(scratch, name);
  const client = new PGlite(dataDir);
  const db = drizzle({ client }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: MIGRATIONS_FOLDER });
  const [owner, ann, ben] = await db
    .insert(users)
    .values([
      { name: "Owner", email: "owner@example.test" },
      { name: "Ann", email: "ann@example.test" },
      { name: "Ben", email: "ben@example.test" },
    ])
    .returning();
  for (const user of [owner, ann, ben]) {
    await createFamilyWithOwner(db, user, `${user.name}s`, { cap: 1 });
  }
  await client.close();
  return { dataDir, ann };
}

async function inspect<T>(dataDir: string, read: (db: Db) => Promise<T>): Promise<T> {
  const client = new PGlite(dataDir);
  try {
    return await read(drizzle({ client }) as unknown as Db);
  } finally {
    await client.close();
  }
}

async function cli(
  argv: string[],
  {
    env = {},
    files = [],
    dataDir,
  }: { env?: Record<string, string | undefined>; files?: EnvFile[]; dataDir?: string } = {},
) {
  const lines: string[] = [];
  const openDb = vi.fn(openExistingDb);
  const loadEnv = vi.fn(() => ({
    files,
    env: Object.assign(
      {},
      ...[...files].reverse().map((f) => f.env),
      dataDir ? { PGLITE_DATA_DIR: dataDir } : {},
      env,
    ),
  }));
  const code = await runWaitlistCli({
    argv,
    env,
    loadEnv,
    openDb,
    closeDb,
    log: (line) => lines.push(line),
    root: scratch,
  });
  return { code, out: lines.join("\n"), openDb, loadEnv };
}

describe("on a local database", { timeout: 60_000 }, () => {
  it("--list prints the count, the cap and each entry, oldest first, and writes nothing", async () => {
    const { dataDir } = await waitlistDir("list");
    const { code, out } = await cli(["--list"], { dataDir });
    expect(code).toBe(0);
    expect(out).toMatch(/Database: local PGlite \(fingerprint [0-9a-f]{10}\)/);
    expect(out).toContain("Schema: 0010_waitlist_entries, this checkout's latest");
    expect(out).toContain("Families: 1 (cap 35)");
    expect(out).toContain("Waitlist: 2 (2 waiting, 0 approved)");
    expect(out.indexOf("ann@example.test  waiting")).toBeLessThan(
      out.indexOf("ben@example.test  waiting"),
    );
    expect(out).not.toContain(dataDir);
  });

  it("--approve approves that entry only, and says so", async () => {
    const { dataDir, ann } = await waitlistDir("approve");
    const first = await cli(["--approve", "Ann@Example.test"], { dataDir });
    expect(first.code).toBe(0);
    expect(first.out).toContain("Approved: they can start a family now");
    expect(await inspect(dataDir, (db) => waitlistStatus(db, ann.id))).toBe("approved");

    const again = await cli(["--approve", "ann@example.test"], { dataDir });
    expect(again.code).toBe(0);
    expect(again.out).toContain("Already approved. Nothing changed.");

    const listed = await cli(["--list"], { dataDir });
    expect(listed.out).toContain("Waitlist: 2 (1 waiting, 1 approved)");
    expect(listed.out).toMatch(/ann@example\.test {2}approved \d{4}-\d{2}-\d{2}/);
  });

  it("refuses to approve someone not on the waitlist, or no one, with nothing written", async () => {
    const { dataDir } = await waitlistDir("refuse");
    for (const [email, message] of [
      ["owner@example.test", "isn't on the waitlist"],
      ["nobody@example.test", "No user has that email"],
    ]) {
      const { code, out } = await cli(["--approve", email], { dataDir });
      expect(code).toBe(2);
      expect(out).toContain(message);
    }
    expect((await cli(["--list"], { dataDir })).out).toContain("(2 waiting, 0 approved)");
  });

  it("refuses a missing PGlite directory instead of creating one", async () => {
    const { code, out } = await cli(["--list"], { dataDir: path.join(scratch, "missing") });
    expect(code).toBe(2);
    expect(out).toContain("No local PGlite database found");
  });
});

describe("arguments", () => {
  it("takes exactly one of --list and --approve <email>", async () => {
    for (const argv of [
      [],
      ["--approve"],
      ["--approve", "not-an-email"],
      ["--list", "--approve", "a@example.test"],
      ["--list", "--list"],
      ["--apply"],
    ]) {
      const { code, out, loadEnv } = await cli(argv);
      expect(code, argv.join(" ")).toBe(2);
      expect(out).toContain("Usage: pnpm waitlist");
      expect(loadEnv).not.toHaveBeenCalled();
    }
  });
});

describe("--production reads only .env.production.local, or refuses", () => {
  it("refuses without the file's DATABASE_URL, before opening anything", async () => {
    const { code, out, openDb } = await cli(["--production", "--list"], {
      env: { DATABASE_URL: SHELL_URL },
    });
    expect(code).toBe(2);
    expect(out).toContain("--production needs DATABASE_URL in .env.production.local");
    expect(openDb).not.toHaveBeenCalled();
    expect(out).not.toContain("shell-secret");
  });

  it("refuses a shell DATABASE_URL that differs from the file's", async () => {
    const { code, out, openDb } = await cli(["--list", "--production"], {
      env: { DATABASE_URL: SHELL_URL },
      files: [{ name: ".env.production.local", env: { DATABASE_URL: FILE_URL } }],
    });
    expect(code).toBe(2);
    expect(out).toContain("differs from the one in .env.production.local");
    expect(openDb).not.toHaveBeenCalled();
    expect(out).not.toMatch(/shell-secret|file-secret/);
  });

  it("never touches a local database: a local PGlite setting doesn't count", async () => {
    const { dataDir } = await waitlistDir("production-local");
    const { code, openDb } = await cli(["--production", "--approve", "ann@example.test"], {
      dataDir,
    });
    expect(code).toBe(2);
    expect(openDb).not.toHaveBeenCalled();
  });
});

describe("without --production, only a database on this computer", () => {
  it("refuses a DATABASE_URL on another host, before opening anything", async () => {
    for (const argv of [["--list"], ["--approve", "ann@example.test"]]) {
      const fromFile = await cli(argv, {
        files: [{ name: ".env.local", env: { DATABASE_URL: FILE_URL } }],
      });
      expect(fromFile.code).toBe(2);
      expect(fromFile.out).toContain("isn't on this computer");
      expect(fromFile.out).toContain("--production");
      expect(fromFile.openDb).not.toHaveBeenCalled();
      expect(fromFile.out).not.toMatch(/file-secret|ep-file/);

      const fromShell = await cli(argv, { env: { DATABASE_URL: SHELL_URL } });
      expect(fromShell.code).toBe(2);
      expect(fromShell.openDb).not.toHaveBeenCalled();
      expect(fromShell.out).not.toMatch(/shell-secret|ep-shell/);
    }
  });

  it("opens a Postgres URL on localhost, 127.0.0.1 or ::1", async () => {
    for (const url of [
      "postgres://owner@localhost:5432/app",
      "postgres://owner@LOCALHOST/app",
      "postgres://owner@127.0.0.1:1/app",
      "postgres://owner@[::1]:5517/app",
    ]) {
      const opened: unknown[] = [];
      const code = await runWaitlistCli({
        argv: ["--list"],
        env: {},
        loadEnv: () => ({ files: [], env: { DATABASE_URL: url } }),
        openDb: async (target) => {
          opened.push(target);
          throw new Error("not opened");
        },
        closeDb,
        log: () => {},
        root: scratch,
      });
      expect(code, url).toBe(1);
      expect(opened).toEqual([{ driver: "postgres", source: "DATABASE_URL", url }]);
    }
  });
});

describe("tests and CI never open an app database", () => {
  for (const env of [
    { CI: "1" },
    { NODE_ENV: "test" },
    { TEST_POSTGRES_URL: "postgres://postgres@localhost:5517/postgres" },
  ]) {
    it(`refuses under ${Object.keys(env)[0]}, before loading or opening anything`, async () => {
      const { code, out, loadEnv, openDb } = await cli(["--production", "--list"], {
        env: { ...env, DATABASE_URL: SHELL_URL },
      });
      expect(code).toBe(2);
      expect(out).toContain("Refusing");
      expect(loadEnv).not.toHaveBeenCalled();
      expect(openDb).not.toHaveBeenCalled();
    });
  }

  it("the script itself refuses an ambient DATABASE_URL under CI", async () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CI: "1",
      NODE_ENV: "test",
      DATABASE_URL: "postgres://nobody:ambient-secret@127.0.0.1:1/app",
    };
    const { code, out } = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(
        process.execPath,
        [path.join(process.cwd(), "scripts", "waitlist.mjs"), "--production", "--list"],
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
