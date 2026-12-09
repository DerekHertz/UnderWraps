// `pnpm demo:waitlist <seed | serve | remove-one | approve <email>>` (DER-89): the family-cap
// waitlist on your own computer, in a throwaway PGlite database in the OS temp folder. `seed` fills
// it to FAMILY_CAP with the e2e cap seed (e2e/cap-seed.ts), `serve` runs `next dev` on it with test
// sign-in, `remove-one` deletes one seeded family, `approve` runs `pnpm waitlist --approve` on it.
// Stop `serve` (Ctrl+C) before the others: one process at a time opens a PGlite folder. Local only:
// it refuses if DATABASE_URL, DATABASE_URL_UNPOOLED or VERCEL_ENV is set at all (even empty) in the
// shell or in a development .env file, or NODE_ENV=test. Its children get DATABASE_URL and
// DATABASE_URL_UNPOOLED set to "", which Next's env loader never overrides, so an .env file that
// appears while `next dev` or `pnpm waitlist` runs can't point them at Postgres.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import nextEnv from "@next/env";

const root = path.resolve(import.meta.dirname, "..");
const port = process.env.DEMO_PORT ?? "3310";
const [command, email] = process.argv.slice(2);
const refuse = (why) => {
  console.error(`demo:waitlist: refusing, ${why}`);
  process.exit(2);
};

if (process.env.NODE_ENV === "test") refuse("NODE_ENV=test is set.");
// Development files only (.env.development.local, .env.local, .env.development, .env), as `next dev`.
// Forced reload: an inherited __NEXT_PROCESSED_ENV would otherwise skip the files.
const { combinedEnv } = nextEnv.loadEnvConfig(root, true, { info() {}, error() {} }, true);
const remote = ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "VERCEL_ENV"].filter(
  (k) => combinedEnv[k] !== undefined,
);
if (remote.length > 0) refuse(`${remote.join(" and ")} set (shell or .env file).`);
if (combinedEnv.NODE_ENV === "test") refuse("NODE_ENV=test is set (.env file).");

// An absolute local folder, with symlinks and junctions resolved (native: a mapped network drive
// resolves to its UNC path), that `seed` made: only then does it delete or open anything there.
const isLocal = (p) => path.isAbsolute(p) && !/^[\\/]{2}/.test(p);
if (!isLocal(tmpdir()) || !statSync(tmpdir(), { throwIfNoEntry: false })?.isDirectory()) {
  refuse(`the temp folder (${tmpdir()}) isn't an existing absolute local folder.`);
}
const dir = path.join(realpathSync.native(tmpdir()), "gift-app-waitlist-demo");
const marker = path.join(dir, ".gift-app-waitlist-demo");
if (!isLocal(dir)) refuse(`${dir} isn't a local path.`);
// lstat: a symlink or junction is neither a file nor a directory here.
const isReal = (p, kind) => lstatSync(p, { throwIfNoEntry: false })?.[kind]() === true;
if (existsSync(dir) && (realpathSync.native(dir) !== dir || !isReal(marker, "isFile"))) {
  refuse(`${dir} exists but wasn't made by \`pnpm demo:waitlist seed\`. Nothing was changed.`);
}

const env = {
  ...process.env,
  DATABASE_URL: "",
  DATABASE_URL_UNPOOLED: "",
  E2E_DB_ROOT: dir,
  PGLITE_DATA_DIR: path.join(dir, "db"),
};
if (command !== "seed" && !existsSync(env.PGLITE_DATA_DIR)) {
  console.error("demo:waitlist: no demo database yet. Run `pnpm demo:waitlist seed` first.");
  process.exit(2);
}
if (
  command !== "seed" &&
  (!isReal(env.PGLITE_DATA_DIR, "isDirectory") ||
    realpathSync.native(env.PGLITE_DATA_DIR) !== env.PGLITE_DATA_DIR)
) {
  refuse(`${env.PGLITE_DATA_DIR} isn't a real folder (a link?). Nothing was opened.`);
}
const node = (...args) => {
  const run = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit", env });
  if (run.status !== 0) process.exit(run.status ?? 1);
};

if (command === "seed") {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  writeFileSync(marker, "Made by `pnpm demo:waitlist seed`; deleted by the next seed.\n");
  node("--conditions=react-server", "--import", "tsx", "e2e/cap-seed.ts");
  console.log(`Database: ${env.PGLITE_DATA_DIR}. Next: pnpm demo:waitlist serve`);
} else if (command === "serve") {
  Object.assign(env, { AUTH_TEST_MODE: "1", AUTH_SECRET: "demo-only-not-a-secret-0123456789" });
  delete env.E2E_FAMILY_CAP;
  console.log(
    `Open http://127.0.0.1:${port}/sign-in and use the test sign-in (any @example.test).`,
  );
  const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
  node(next, "dev", "--hostname", "127.0.0.1", "--port", port);
} else if (command === "remove-one") {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(env.PGLITE_DATA_DIR);
  const gone = await db.query(
    "delete from families where id = (select id from families where name like 'Filler %' " +
      "order by created_at desc limit 1) returning name",
  );
  const [{ count }] = (await db.query("select count(*)::int as count from families")).rows;
  await db.close();
  console.log(
    `Removed: ${gone.rows.map((r) => r.name).join("") || "nothing"}. Families: ${count}.`,
  );
} else if (command === "approve" && email) {
  node(path.join(root, "scripts", "waitlist.mjs"), "--approve", email);
} else {
  console.error("Usage: pnpm demo:waitlist <seed | serve | remove-one | approve <email>>");
  process.exit(2);
}
