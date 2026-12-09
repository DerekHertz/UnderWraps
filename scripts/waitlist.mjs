// `pnpm waitlist [--production] (--list | --approve <email> [--fingerprint <fingerprint>])`
// (DER-89): lists the family-cap waitlist, or lets one waitlisted user start a family past the
// cap. A production approval needs --fingerprint, the one --list printed on its Connected: line,
// and refuses unless it is the connected database's. See docs/deploy.md, "Family cap and waitlist".
//
// Runs src/family/waitlist-cli.ts under tsx with the react-server condition, as
// scripts/backfill-previews.mjs does, so it shares that script's database checks: it loads the
// environment files, picks the database (refusing a conflicting or test/CI one) and never
// migrates it.
import { spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const child = spawn(
  process.execPath,
  [
    "--conditions=react-server",
    "--import",
    "tsx",
    path.join(root, "src", "family", "waitlist-cli.ts"),
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit", env: { ...process.env, WAITLIST_CLI: "1" } },
);
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
