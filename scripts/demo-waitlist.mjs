// `pnpm demo:waitlist <seed | serve | remove-one | approve <email>>` (DER-89): the family-cap
// waitlist on your own computer, in a throwaway PGlite database in the OS temp folder. `seed` fills
// it to FAMILY_CAP with the e2e cap seed (e2e/cap-seed.ts), `serve` runs `next dev` on it with test
// sign-in, `remove-one` deletes one seeded family, `approve` runs `pnpm waitlist --approve` on it.
// Stop `serve` (Ctrl+C) before the others: one process at a time opens a PGlite folder. Local only:
// it refuses if DATABASE_URL, DATABASE_URL_UNPOOLED or VERCEL_ENV is set in the shell or in a
// development .env file, so the app and the seed always open the PGlite folder below.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import nextEnv from "@next/env";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(tmpdir(), "gift-app-waitlist-demo");
const port = process.env.DEMO_PORT ?? "3310";
const [command, email] = process.argv.slice(2);

// Development files only (.env.development.local, .env.local, .env.development, .env), as `next dev`.
const { combinedEnv } = nextEnv.loadEnvConfig(root, true, { info() {}, error() {} });
const remote = ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "VERCEL_ENV"].filter(
  (k) => combinedEnv[k],
);
if (remote.length > 0) {
  console.error(`demo:waitlist: refusing, ${remote.join(" and ")} set (shell or .env file).`);
  process.exit(2);
}
const env = { ...process.env, E2E_DB_ROOT: dir, PGLITE_DATA_DIR: path.join(dir, "db") };
if (command !== "seed" && !existsSync(env.PGLITE_DATA_DIR)) {
  console.error("demo:waitlist: no demo database yet. Run `pnpm demo:waitlist seed` first.");
  process.exit(2);
}
const node = (...args) => {
  const run = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit", env });
  if (run.status !== 0) process.exit(run.status ?? 1);
};

if (command === "seed") {
  rmSync(dir, { recursive: true, force: true });
  node("--conditions=react-server", "--import", "tsx", "e2e/cap-seed.ts");
  console.log(`Database: ${env.PGLITE_DATA_DIR}. Next: pnpm demo:waitlist serve`);
} else if (command === "serve") {
  Object.assign(env, { AUTH_TEST_MODE: "1", AUTH_SECRET: "demo-only-not-a-secret-0123456789" });
  delete env.E2E_FAMILY_CAP;
  console.log(
    `Open http://localhost:${port}/sign-in and use the test sign-in (any @example.test).`,
  );
  node(path.join(root, "node_modules", "next", "dist", "bin", "next"), "dev", "--port", port);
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
