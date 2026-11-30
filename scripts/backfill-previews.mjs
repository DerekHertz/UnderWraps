// `pnpm backfill:previews [--production] [--apply] [--from <position>]` (#98): fills empty price,
// picture and stand-in titles on wishes saved with a link. A dry run unless --apply. See
// docs/deploy.md, "Backfill link details".
//
// Runs src/links/backfill-cli.ts under tsx with the react-server condition, so the link preview's
// `server-only` guard resolves as it does on the server. That file loads the environment files,
// picks the database (refusing a conflicting or test/CI one) and never migrates it.
import { spawn } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const child = spawn(
  process.execPath,
  [
    "--conditions=react-server",
    "--import",
    "tsx",
    path.join(root, "src", "links", "backfill-cli.ts"),
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit", env: { ...process.env, BACKFILL_PREVIEWS_CLI: "1" } },
);
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
