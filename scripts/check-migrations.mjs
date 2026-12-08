// `pnpm check:migrations [base-ref]`: fails when drizzle/ at HEAD is not backward-compatible with
// the merge base of HEAD and the base ref (default origin/main; or MIGRATIONS_BASE_REF). The rules
// are in scripts/check-migrations-lib.mjs and docs/deploy.md. Needs only git: no database, no secrets.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { checkMigrations, RULES } from "./check-migrations-lib.mjs";

const git = (/** @type {string[]} */ args, /** @type {string} */ cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** Every file under drizzle/ at `ref`, by path. */
function drizzleAt(/** @type {string} */ ref, /** @type {string} */ root) {
  const files = new Map();
  const paths = git(["ls-tree", "-r", "-z", "--name-only", ref, "--", "drizzle/"], root)
    .split("\0")
    .filter(Boolean);
  for (const path of paths) files.set(path, git(["cat-file", "blob", `${ref}:${path}`], root));
  return files;
}

function main() {
  const baseRef = process.argv[2] || process.env.MIGRATIONS_BASE_REF || "origin/main";
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  let mergeBase;
  try {
    git(["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`], root);
    mergeBase = git(["merge-base", "HEAD", baseRef], root).trim();
  } catch {
    console.error(
      `check:migrations: no merge base between HEAD and ${baseRef}. Fetch it (git fetch origin main), or in CI check out with fetch-depth: 0.`,
    );
    process.exit(2);
  }

  const { errors, contracts, newMigrations } = checkMigrations(
    drizzleAt(mergeBase, root),
    drizzleAt("HEAD", root),
  );
  console.log(`check:migrations: HEAD against ${baseRef} (merge base ${mergeBase.slice(0, 12)})`);
  console.log(`New migrations: ${newMigrations.length ? newMigrations.join(", ") : "none"}`);
  for (const c of contracts) {
    console.log(`CONTRACT ${c.file}:${c.line}: ${c.reason}`);
    for (const f of c.allowed)
      console.log(
        `  allows ${RULES[/** @type {keyof typeof RULES} */ (f.rule)]}${f.line ? ` (line ${f.line})` : ""}: ${f.excerpt}`,
      );
  }
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    console.error(
      "\nThe previous release keeps serving while a deploy migrates and after a rollback, so every migration must work with it (expand/contract, docs/deploy.md). Split the change: expand now, contract in a later release with a `-- contract: <reason>` comment line.",
    );
    process.exit(1);
  }
  console.log("PASS");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
