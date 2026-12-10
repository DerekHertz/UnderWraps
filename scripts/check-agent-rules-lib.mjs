// `pnpm check:agent-rules`: each agent-facing rule has a stable id in scripts/agent-rules.json
// and one enforcer, and every statement of that id agrees.
//
// A statement is one line in an agent-facing file:
//   <!-- rule: <id> = <value> -->
// id is `[a-z][a-z0-9-]*`. value is `[a-z0-9][a-z0-9-]*`. The enforcer is `judgment` when the
// rule cannot be mechanized, or a repo-relative path to the test, lint, gate step or script
// that enforces it. That path has to be a file in the checkout.

const ID = /^[a-z][a-z0-9-]*$/;
const markerPattern = () => /<!--\s*rule:\s*([a-z][a-z0-9-]*)\s*=\s*([a-z0-9][a-z0-9-]*)\s*-->/g;
const MARKER_START = /<!--\s*rule:/;

/** Tracked files whose rule statements this check reads. */
export function isAgentFacing(file) {
  return (
    file === "AGENTS.md" ||
    file === "CLAUDE.md" ||
    file === "cos.json" ||
    file === "README.md" ||
    (file.startsWith("docs/") && file.endsWith(".md")) ||
    file.startsWith(".claude/")
  );
}

/**
 * @param {string} enforcer
 * @param {(path: string) => boolean} fileExists
 */
function enforcerResolves(enforcer, fileExists) {
  if (enforcer === "judgment") return true;
  if (enforcer.split("/").includes("..") || enforcer.startsWith("/") || enforcer.includes("\\")) {
    return false;
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(enforcer)) return false;
  return fileExists(enforcer);
}

/**
 * @param {{ registry: { rules?: unknown }, files: { path: string, text: string }[], fileExists: (path: string) => boolean }} input
 * @returns {{ errors: string[] }}
 */
export function checkAgentRules({ registry, files, fileExists }) {
  const errors = [];
  if (!registry || !Array.isArray(registry.rules)) {
    return { errors: ["scripts/agent-rules.json: rules must be an array"] };
  }

  /** @type {Map<string, { id: string, enforcer?: unknown }>} */
  const byId = new Map();
  for (const rule of registry.rules) {
    const id =
      rule && typeof rule === "object" ? /** @type {{ id?: unknown }} */ (rule).id : undefined;
    if (typeof id !== "string" || !ID.test(id)) {
      errors.push(`scripts/agent-rules.json: ${JSON.stringify(id)} is not a stable rule id`);
      continue;
    }
    if (byId.has(id)) errors.push(`${id}: registered more than once`);
    byId.set(id, /** @type {{ id: string, enforcer?: unknown }} */ (rule));
    const enforcer = /** @type {{ enforcer?: unknown }} */ (rule).enforcer;
    if (typeof enforcer !== "string" || enforcer === "") {
      errors.push(`${id}: no enforcer`);
    } else if (!enforcerResolves(enforcer, fileExists)) {
      errors.push(`${id}: enforcer ${enforcer} does not resolve`);
    }
  }

  /** @type {Map<string, { file: string, line: number, value: string }[]>} */
  const stated = new Map();
  const sortedFiles = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const file of sortedFiles) {
    const lines = file.text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!MARKER_START.test(line)) continue;
      const marker = markerPattern();
      const matches = [...line.matchAll(marker)];
      const stripped = line.replace(markerPattern(), "");
      if (matches.length === 0 || MARKER_START.test(stripped)) {
        errors.push(`${file.path}:${i + 1}: malformed rule marker`);
      }
      for (const match of matches) {
        const id = match[1];
        if (!byId.has(id)) errors.push(`${file.path}:${i + 1}: rule ${id} has no enforcer`);
        const list = stated.get(id) ?? [];
        list.push({ file: file.path, line: i + 1, value: match[2] });
        stated.set(id, list);
      }
    }
  }

  for (const id of [...stated.keys()].sort()) {
    const list = stated.get(id) ?? [];
    const values = [...new Set(list.map((s) => s.value))];
    if (values.length > 1) {
      const where = list.map((s) => `  ${s.file}:${s.line}: ${s.value}`).join("\n");
      errors.push(`${id}: conflicting values\n${where}`);
    }
  }
  for (const id of [...byId.keys()].sort()) {
    if (!stated.has(id)) errors.push(`${id}: registered but not stated in an agent-facing file`);
  }
  return { errors };
}
