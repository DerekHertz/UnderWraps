// Pure logic for `pnpm check:migrations` (scripts/check-migrations.mjs). Production migrates during
// the build, before the new code takes traffic, and the previous release can keep serving after a
// failed smoke test or a rollback. So migration history is append-only and every new migration must
// be safe for the previous release (expand/contract, docs/deploy.md), unless it carries a
// `-- contract: <reason>` comment line.

export const JOURNAL = "drizzle/meta/_journal.json";

export const RULES = {
  "drop-table": "DROP TABLE",
  "drop-column": "DROP COLUMN",
  rename: "RENAME (table or column)",
  "alter-column-type": "ALTER COLUMN ... TYPE",
  "set-not-null": "SET NOT NULL",
  "drop-type": "DROP TYPE",
  "enum-value-removed": "removed enum value",
  "add-not-null-column": "ADD COLUMN ... NOT NULL with no DEFAULT, GENERATED or IDENTITY",
};

/**
 * @typedef {{ type: "word" | "ident" | "string" | "number" | "op" | "break", value: string, raw: string, line: number }} Token
 * @typedef {{ line: number, text: string, ownLine: boolean }} LineComment
 * @typedef {{ rule: string, line: number, excerpt: string }} Finding
 */

const WORD_START = /[A-Za-z_\u0080-￿]/;
const WORD_CHAR = /[A-Za-z0-9_$\u0080-￿]/;
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/y;

/**
 * Splits SQL into tokens. Comments are dropped (line comments are returned separately, for the
 * contract marker); string literals, dollar-quoted bodies and quoted identifiers become one token,
 * so nothing inside them reads as a keyword. drizzle's `--> statement-breakpoint` becomes a
 * `break` token. An unterminated string, identifier or comment throws: the check fails closed.
 * @param {string} sql
 * @returns {{ tokens: Token[], comments: LineComment[] }}
 */
export function tokenize(sql) {
  /** @type {Token[]} */
  const tokens = [];
  /** @type {LineComment[]} */
  const comments = [];
  let i = 0;
  let line = 1;
  const n = sql.length;

  const advance = (/** @type {number} */ to) => {
    for (let k = i; k < to; k++) if (sql[k] === "\n") line++;
    i = to;
  };
  const push = (
    /** @type {Token["type"]} */ type,
    /** @type {string} */ value,
    /** @type {number} */ end,
  ) => {
    tokens.push({ type, value, raw: sql.slice(i, end), line });
    advance(end);
  };
  const quoted = (/** @type {number} */ from, /** @type {string} */ q, backslash = false) => {
    // Scans a '…' or "…" literal opening at `from`, with doubled-quote (and optional backslash)
    // escapes. Returns the index after the closing quote and the unescaped contents.
    let k = from + 1;
    let out = "";
    for (;;) {
      if (k >= n) throw new Error(`unterminated ${q === "'" ? "string" : "quoted identifier"}`);
      const c = sql[k];
      if (backslash && c === "\\") {
        out += sql[k + 1] ?? "";
        k += 2;
      } else if (c === q && sql[k + 1] === q) {
        out += q;
        k += 2;
      } else if (c === q) {
        return { end: k + 1, value: out };
      } else {
        out += c;
        k++;
      }
    }
  };

  while (i < n) {
    const c = sql[i];
    DOLLAR_TAG.lastIndex = i;
    const dollar = c === "$" && DOLLAR_TAG.test(sql) ? sql.slice(i, DOLLAR_TAG.lastIndex) : null;
    if (/\s/.test(c)) {
      advance(i + 1);
    } else if (c === "-" && sql[i + 1] === "-") {
      let end = sql.indexOf("\n", i);
      if (end === -1) end = n;
      const text = sql.slice(i + 2, end).replace(/\r$/, "");
      if (/^>\s*statement-breakpoint\b/.test(text)) push("break", "", end);
      else {
        const before = sql.slice(sql.lastIndexOf("\n", i - 1) + 1, i);
        comments.push({ line, text, ownLine: /^\s*$/.test(before) });
        advance(end);
      }
    } else if (c === "/" && sql[i + 1] === "*") {
      // Postgres block comments nest.
      let depth = 1;
      let k = i + 2;
      while (depth > 0) {
        if (k >= n) throw new Error("unterminated block comment");
        const pair = sql.slice(k, k + 2);
        if (pair === "/*" || pair === "*/") {
          depth += pair === "/*" ? 1 : -1;
          k += 2;
        } else k++;
      }
      advance(k);
    } else if (c === "'") {
      const { end, value } = quoted(i, "'");
      push("string", value, end);
    } else if (/[eE]/.test(c) && sql[i + 1] === "'") {
      const { end, value } = quoted(i + 1, "'", true);
      push("string", value, end);
    } else if (/[bBxXnN]/.test(c) && sql[i + 1] === "'") {
      const { end, value } = quoted(i + 1, "'");
      push("string", value, end);
    } else if (/[uU]/.test(c) && sql[i + 1] === "&" && (sql[i + 2] === "'" || sql[i + 2] === '"')) {
      const q = sql[i + 2];
      const { end, value } = quoted(i + 2, q);
      push(q === "'" ? "string" : "ident", value, end);
    } else if (c === '"') {
      const { end, value } = quoted(i, '"');
      push("ident", value, end);
    } else if (dollar) {
      const close = sql.indexOf(dollar, i + dollar.length);
      if (close === -1) throw new Error(`unterminated dollar-quoted string ${dollar}`);
      push("string", sql.slice(i + dollar.length, close), close + dollar.length);
    } else if (WORD_START.test(c)) {
      let k = i + 1;
      while (k < n && WORD_CHAR.test(sql[k])) k++;
      push("word", sql.slice(i, k).toUpperCase(), k);
    } else if (/[0-9]/.test(c)) {
      let k = i + 1;
      while (k < n && /[0-9A-Za-z_.]/.test(sql[k])) k++;
      push("number", sql.slice(i, k), k);
    } else {
      push("op", c, i + 1);
    }
  }
  return { tokens, comments };
}

/**
 * Groups tokens into statements at `;` and at drizzle's statement breakpoints. Each token gets its
 * parenthesis depth within its statement.
 * @param {Token[]} tokens
 * @returns {(Token & { depth: number })[][]}
 */
export function splitStatements(tokens) {
  const statements = [];
  /** @type {(Token & { depth: number })[]} */
  let current = [];
  let depth = 0;
  for (const t of tokens) {
    if (t.type === "break" || (t.type === "op" && t.value === ";")) {
      if (current.length) statements.push(current);
      current = [];
      depth = 0;
      continue;
    }
    if (t.type === "op" && t.value === ")") depth = Math.max(0, depth - 1);
    current.push({ ...t, depth });
    if (t.type === "op" && t.value === "(") depth++;
  }
  if (current.length) statements.push(current);
  return statements;
}

const isWord = (/** @type {Token | undefined} */ t, /** @type {string[]} */ ...words) =>
  t?.type === "word" && (words.length === 0 || words.includes(t.value));

// Word sequences that are breaking wherever they appear in a statement.
const SEQUENCES = [
  [["DROP", "TABLE"], "drop-table"],
  [["DROP", "COLUMN"], "drop-column"],
  [["DROP", "TYPE"], "drop-type"],
  [["SET", "NOT", "NULL"], "set-not-null"],
  [["SET", "DATA", "TYPE"], "alter-column-type"],
  [["RENAME", "COLUMN"], "rename"],
  // Postgres can't drop an enum value; renaming one removes the old value, and a future
  // DROP VALUE would too. Recreating the type is caught by DROP TYPE.
  [["RENAME", "VALUE"], "enum-value-removed"],
  [["DROP", "VALUE"], "enum-value-removed"],
];

const TABLE_CONSTRAINTS = ["CONSTRAINT", "CHECK", "UNIQUE", "PRIMARY", "FOREIGN", "EXCLUDE"];

/**
 * The ALTER TABLE action that starts each comma-separated clause, with COLUMN optional as
 * Postgres allows (`ALTER TABLE t DROP c`, `ALTER TABLE t ALTER c TYPE int`, `ADD c int NOT NULL`).
 * @param {(Token & { depth: number })[]} action
 * @returns {string[]}
 */
function alterTableAction(action) {
  const [a0, a1] = action;
  if (!isWord(a0)) return [];
  if (a0.value === "RENAME") return isWord(a1, "CONSTRAINT") ? [] : ["rename"];
  if (a0.value === "DROP") return isWord(a1, "CONSTRAINT") ? [] : ["drop-column"];
  if (a0.value === "ALTER") {
    if (isWord(a1, "CONSTRAINT")) return [];
    let k = isWord(a1, "COLUMN") ? 2 : 1;
    k++; // the column name
    if (isWord(action[k], "TYPE")) return ["alter-column-type"];
    if (isWord(action[k], "SET") && isWord(action[k + 1], "DATA")) return ["alter-column-type"];
    if (isWord(action[k], "SET") && isWord(action[k + 1], "NOT") && isWord(action[k + 2], "NULL"))
      return ["set-not-null"];
    return [];
  }
  if (a0.value === "ADD") {
    if (isWord(a1, ...TABLE_CONSTRAINTS)) return [];
    const top = action.filter((t) => t.depth === 0);
    const has = (/** @type {string} */ w) => top.some((t) => isWord(t, w));
    // A column may carry a named constraint: `ADD c int CONSTRAINT c_nn NOT NULL`.
    const notNull = top.some(
      (t, k) =>
        (isWord(t, "NOT") && isWord(top[k + 1], "NULL") && !isWord(top[k - 1], "IS")) ||
        (isWord(t, "PRIMARY") && isWord(top[k + 1], "KEY")),
    );
    if (notNull && !has("DEFAULT") && !has("GENERATED") && !has("IDENTITY"))
      return ["add-not-null-column"];
  }
  return [];
}

/**
 * The breaking rules one statement trips.
 * @param {(Token & { depth: number })[]} st
 * @param {number} nesting how deep inside DO bodies / dynamic SQL this statement is
 * @returns {string[]}
 */
function statementRules(st, nesting = 0) {
  const rules = new Set();
  for (let k = 0; k < st.length; k++) {
    for (const [words, rule] of SEQUENCES) {
      if (words.every((w, j) => isWord(st[k + j], w))) rules.add(rule);
    }
  }
  if (isWord(st[0], "ALTER") && isWord(st[1], "TABLE")) {
    let k = 2;
    if (isWord(st[k], "IF") && isWord(st[k + 1], "EXISTS")) k += 2;
    if (isWord(st[k], "ONLY")) k++;
    // The table name: dotted parts, a trailing `*`, or a format() placeholder like %I.
    if (st[k]?.type === "op" && st[k].value === "%") k++;
    k++;
    while (st[k]?.type === "op" && st[k].value === "." && st[k + 1]) k += 2;
    if (st[k]?.type === "op" && st[k].value === "*") k++;
    let action = [];
    for (; k <= st.length; k++) {
      const t = st[k];
      if (!t || (t.type === "op" && t.value === "," && t.depth === 0)) {
        for (const r of alterTableAction(action)) rules.add(r);
        action = [];
      } else action.push(t);
    }
  }
  // A DO block runs at migration time: scan its body, and the strings inside it (EXECUTE).
  if ((isWord(st[0], "DO") || nesting > 0) && nesting < 3) {
    for (const t of st) {
      if (t.type !== "string") continue;
      try {
        for (const inner of splitStatements(tokenize(t.value).tokens)) {
          for (const r of statementRules(inner, nesting + 1)) rules.add(r);
        }
      } catch {
        // A plain string literal that isn't SQL (a RAISE message, say).
      }
    }
  }
  return [...rules];
}

/**
 * Breaking statements in one migration, and its `-- contract: <reason>` marker lines.
 * @param {string} sql
 */
export function analyzeSql(sql) {
  const { tokens, comments } = tokenize(sql);
  /** @type {Finding[]} */
  const findings = [];
  for (const st of splitStatements(tokens)) {
    const excerpt = st
      .map((t) => (t.type === "string" ? "'…'" : t.raw))
      .join(" ")
      .replace(/ ([,)])/g, "$1")
      .replace(/ \. /g, ".")
      .replace(/\( /g, "(");
    for (const rule of statementRules(st)) {
      findings.push({
        rule,
        line: st[0].line,
        excerpt: excerpt.length > 120 ? `${excerpt.slice(0, 117)}...` : excerpt,
      });
    }
  }
  const contracts = comments
    .filter((c) => c.ownLine && /^\s*contract\s*:/i.test(c.text))
    .map((c) => ({ line: c.line, reason: c.text.replace(/^\s*contract\s*:/i, "").trim() }));
  return { findings, contracts };
}

/**
 * Enum values present in `prev` and missing from `next` (drizzle snapshots, JSON text).
 * @param {string | undefined} prev
 * @param {string | undefined} next
 * @returns {string[]}
 */
export function removedEnumValues(prev, next) {
  if (!prev || !next) return [];
  const a = JSON.parse(prev).enums ?? {};
  const b = JSON.parse(next).enums ?? {};
  const removed = [];
  for (const [key, e] of Object.entries(a)) {
    const kept = b[key]?.values ?? [];
    for (const v of e.values ?? []) if (!kept.includes(v)) removed.push(`${key}.${v}`);
  }
  return removed;
}

const snapshotPath = (/** @type {string} */ tag) =>
  `drizzle/meta/${tag.split("_")[0]}_snapshot.json`;

/**
 * Compares drizzle/ at the merge base with HEAD.
 * @param {Map<string, string>} base path ("drizzle/…") to file contents at the merge base
 * @param {Map<string, string>} head path to file contents at HEAD
 */
export function checkMigrations(base, head) {
  /** @type {string[]} */
  const errors = [];
  /** @type {{ file: string, line: number, reason: string, allowed: Finding[] }[]} */
  const contracts = [];

  // 1. History is append-only.
  for (const [path, contents] of base) {
    if (path === JOURNAL) continue;
    if (!head.has(path)) errors.push(`${path}: removed. Migration history is append-only.`);
    else if (head.get(path) !== contents)
      errors.push(`${path}: edited. Migration history is append-only; add a new migration.`);
  }

  const parse = (/** @type {string | undefined} */ text, /** @type {string} */ where) => {
    if (text === undefined) return { version: undefined, dialect: undefined, entries: [] };
    try {
      return JSON.parse(text);
    } catch (e) {
      errors.push(`${JOURNAL} at ${where}: not valid JSON (${/** @type {Error} */ (e).message}).`);
      return { entries: [] };
    }
  };
  const baseJournal = parse(base.get(JOURNAL), "the merge base");
  const headJournal = parse(head.get(JOURNAL), "HEAD");
  if (base.has(JOURNAL) && !head.has(JOURNAL)) errors.push(`${JOURNAL}: removed.`);
  for (const key of ["version", "dialect"]) {
    if (base.has(JOURNAL) && baseJournal[key] !== headJournal[key])
      errors.push(`${JOURNAL}: "${key}" changed from ${baseJournal[key]} to ${headJournal[key]}.`);
  }
  const baseEntries = baseJournal.entries ?? [];
  const headEntries = headJournal.entries ?? [];
  baseEntries.forEach((/** @type {any} */ entry, /** @type {number} */ k) => {
    if (JSON.stringify(entry) !== JSON.stringify(headEntries[k]))
      errors.push(
        `${JOURNAL}: entry ${k} (${entry.tag}) was edited, removed or reordered. Existing entries are append-only.`,
      );
  });

  const newEntries = headEntries.slice(baseEntries.length);
  const journaled = new Set(headEntries.map((/** @type {any} */ e) => `drizzle/${e.tag}.sql`));
  for (const path of head.keys()) {
    if (path.endsWith(".sql") && !base.has(path) && !journaled.has(path))
      errors.push(`${path}: not in ${JOURNAL}, so drizzle would never apply it.`);
  }

  // 2. Each new migration is backward-compatible, or says why it isn't.
  newEntries.forEach((/** @type {any} */ entry, /** @type {number} */ j) => {
    const k = baseEntries.length + j;
    const prev = headEntries[k - 1];
    const file = `drizzle/${entry.tag}.sql`;
    if (entry.idx !== k) errors.push(`${JOURNAL}: entry ${k} (${entry.tag}) has idx ${entry.idx}.`);
    // drizzle applies a migration only if its `when` is after the last applied one's, so an
    // older timestamp (a migration generated on a branch before main's latest) is silently skipped.
    if (prev && !(entry.when > prev.when))
      errors.push(
        `${JOURNAL}: entry ${k} (${entry.tag}) has "when" ${entry.when}, not after ${prev.tag}'s ${prev.when}; drizzle would skip it in production. Regenerate it on top of main.`,
      );
    const sql = head.get(file);
    if (sql === undefined) {
      errors.push(`${file}: in ${JOURNAL} but missing.`);
      return;
    }

    let analysis;
    try {
      analysis = analyzeSql(sql);
    } catch (e) {
      errors.push(`${file}: could not parse (${/** @type {Error} */ (e).message}).`);
      return;
    }
    const findings = [...analysis.findings];
    const removed = removedEnumValues(
      prev ? head.get(snapshotPath(prev.tag)) : JSON.stringify({ enums: {} }),
      head.get(snapshotPath(entry.tag)),
    );
    for (const v of removed)
      findings.push({ rule: "enum-value-removed", line: 0, excerpt: `snapshot drops ${v}` });

    for (const c of analysis.contracts) {
      if (!c.reason) errors.push(`${file}:${c.line}: "-- contract:" needs a reason.`);
    }
    const marker = analysis.contracts.find((c) => c.reason);
    if (marker) {
      contracts.push({ file, line: marker.line, reason: marker.reason, allowed: findings });
      return;
    }
    for (const f of findings) {
      errors.push(
        `${file}${f.line ? `:${f.line}` : ""}: ${RULES[/** @type {keyof typeof RULES} */ (f.rule)]} is not backward-compatible with the previous release: ${f.excerpt}`,
      );
    }
  });

  return {
    errors,
    contracts,
    newMigrations: newEntries.map((/** @type {any} */ e) => e.tag),
  };
}
