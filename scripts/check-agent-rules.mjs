// `pnpm check:agent-rules`: fails when an agent-facing rule has no enforcer, an enforcer path
// is not a file in this checkout, or two statements give one rule id different values.
// Needs only git and the checkout. No database, no secrets.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkAgentRules, isAgentFacing } from "./check-agent-rules-lib.mjs";

const git = (/** @type {string[]} */ args, /** @type {string} */ cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

function main() {
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  const tracked = git(["ls-files", "-z"], root).split("\0").filter(Boolean);
  const files = tracked.filter(isAgentFacing).map((file) => ({
    path: file,
    text: fs.readFileSync(path.join(root, file), "utf8"),
  }));
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(path.join(root, "scripts/agent-rules.json"), "utf8"));
  } catch (e) {
    console.error(`check:agent-rules: FAIL\nscripts/agent-rules.json: ${e.message}`);
    process.exit(1);
  }
  const { errors } = checkAgentRules({
    registry,
    files,
    fileExists: (rel) => {
      const full = path.join(root, rel);
      return fs.existsSync(full) && fs.statSync(full).isFile();
    },
  });
  if (errors.length) {
    console.error(`check:agent-rules: FAIL\n${errors.join("\n")}`);
    process.exit(1);
  }
  console.log("check:agent-rules: PASS");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
