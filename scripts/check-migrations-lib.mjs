// Pure logic for `pnpm check:migrations` (scripts/check-migrations.mjs). Production migrates during
// the build, before the new code takes traffic, and the previous release can keep serving after a
// failed smoke test or a rollback. So migration history is append-only and every new migration must
// be safe for the previous release (expand/contract, docs/deploy.md), unless it carries a
// `-- contract: <reason>` comment line.
//
// The check is an allowlist: a statement passes only if it parses completely as one of the
// known-safe expand forms below (classifyStatement). Anything else (a DO block, a function, a
// drop, a rename, a statement this parser doesn't fully recognise) needs the contract marker.
// The forms are deliberately narrow: rejecting a safe migration costs one reviewed marker, while
// accepting an unsafe one breaks the release that is serving.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";

export const JOURNAL = "drizzle/meta/_journal.json";
const BREAKPOINT = "--> statement-breakpoint";

/**
 * @typedef {{ type: "word" | "ident" | "string" | "number" | "op", value: string, raw: string, start: number }} Token
 * @typedef {Token & { depth: number }} DToken
 * @typedef {{ start: number, text: string }} LineComment
 * @typedef {{ kind: string, line: number, reason: string, excerpt: string }} Finding
 */

/**
 * The chunks drizzle-orm's migrator sends to Postgres for one migration file, each with its offset
 * in the file. This calls drizzle's own reader (drizzle-kit migrate uses it too), so a drizzle
 * upgrade that changes how files are split changes the guard with it.
 * @param {string} sql
 * @returns {{ text: string, offset: number }[]}
 */
export function drizzleChunks(sql) {
  const dir = mkdtempSync(join(tmpdir(), "check-migrations-"));
  try {
    mkdirSync(join(dir, "meta"));
    const entry = { idx: 0, version: "7", when: 0, tag: "m", breakpoints: true };
    writeFileSync(join(dir, "meta", "_journal.json"), JSON.stringify({ entries: [entry] }));
    writeFileSync(join(dir, "m.sql"), sql, "utf8");
    const [migration] = readMigrationFiles({ migrationsFolder: dir });
    const chunks = migration.sql;
    // Line numbers come from offsets, which assume the chunks tile the file around breakpoints.
    if (chunks.join(BREAKPOINT) !== sql)
      throw new Error(
        "drizzle-orm's migrator no longer splits files at statement breakpoints; update scripts/check-migrations-lib.mjs",
      );
    let offset = 0;
    return chunks.map((/** @type {string} */ text) => {
      const chunk = { text, offset };
      offset += text.length + BREAKPOINT.length;
      return chunk;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const WORD_START = /[A-Za-z_\u0080-￿]/;
const WORD_CHAR = /[A-Za-z0-9_$\u0080-￿]/;
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/y;

/**
 * Splits one chunk of SQL into tokens with Postgres's lexical rules. Comments are dropped (line
 * comments are returned separately, for the contract marker); a `--` comment ends at `\n` or `\r`.
 * String literals, dollar-quoted bodies and quoted identifiers become one token, so nothing inside
 * them reads as a keyword. An unterminated string, identifier or comment throws: the check fails
 * closed. Offsets are relative to `base`.
 * @param {string} sql
 * @param {number} [base]
 * @returns {{ tokens: Token[], comments: LineComment[] }}
 */
export function tokenize(sql, base = 0) {
  /** @type {Token[]} */
  const tokens = [];
  /** @type {LineComment[]} */
  const comments = [];
  let i = 0;
  const n = sql.length;

  const push = (
    /** @type {Token["type"]} */ type,
    /** @type {string} */ value,
    /** @type {number} */ end,
  ) => {
    tokens.push({ type, value, raw: sql.slice(i, end), start: base + i });
    i = end;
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
      i++;
    } else if (c === "-" && sql[i + 1] === "-") {
      let end = i + 2;
      while (end < n && sql[end] !== "\n" && sql[end] !== "\r") end++;
      comments.push({ start: base + i, text: sql.slice(i + 2, end) });
      i = end;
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
      i = k;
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
 * Groups one chunk's tokens into statements at `;`, with each token's parenthesis depth. Postgres
 * ends a statement at a `;` outside parentheses; a `;` inside them (a BEGIN ATOMIC body, a rule)
 * only ever splits a statement the allowlist rejects anyway.
 * @param {Token[]} tokens
 * @returns {DToken[][]}
 */
export function splitStatements(tokens) {
  const statements = [];
  /** @type {DToken[]} */
  let current = [];
  let depth = 0;
  for (const t of tokens) {
    if (t.type === "op" && t.value === ";") {
      if (current.length) statements.push(current);
      current = [];
      depth = 0;
      continue;
    }
    if (t.type === "op" && (t.value === ")" || t.value === "]")) depth--;
    current.push({ ...t, depth });
    if (t.type === "op" && (t.value === "(" || t.value === "[")) depth++;
  }
  if (current.length) statements.push(current);
  return statements;
}

const isWord = (/** @type {Token | undefined} */ t, /** @type {string[]} */ ...words) =>
  t?.type === "word" && (words.length === 0 || words.includes(t.value));
const isOp = (/** @type {Token | undefined} */ t, /** @type {string} */ v) =>
  t?.type === "op" && t.value === v;

/**
 * Why a token's name could differ from what Postgres resolves, or "" if it can't. The tokenizer
 * does not decode `U&` escapes, so `U&"\006eote"` would read as a new name where Postgres sees
 * `note`; the guard rejects every `U&` token and every quoted name with a backslash instead.
 * @param {Token} t
 */
function escapedName(t) {
  if ((t.type === "ident" || t.type === "string") && /^[uU]&/.test(t.raw))
    return "U& (Unicode-escaped) names and strings are not allowed";
  if (t.type === "ident" && t.value.includes("\\"))
    return "quoted names with a backslash are not allowed";
  return "";
}

/** Thrown when a statement is not one of the allowed forms. */
class NotAllowed extends Error {
  /** @param {string} kind @param {string} reason */
  constructor(kind, reason) {
    super(reason);
    this.kind = kind;
  }
}

/** A cursor over one statement's tokens. Every parse step consumes tokens or throws. */
class Cursor {
  /** @param {DToken[]} tokens @param {string} kind */
  constructor(tokens, kind) {
    this.t = tokens;
    this.k = 0;
    this.kind = kind;
  }
  peek(o = 0) {
    return this.t[this.k + o];
  }
  done() {
    return this.k >= this.t.length;
  }
  /** @param {string} reason @returns {never} */
  fail(reason) {
    throw new NotAllowed(this.kind, reason);
  }
  /** Consumes the words in order if they are next. @param {string[]} words */
  words(...words) {
    if (!words.every((w, j) => isWord(this.peek(j), w))) return false;
    this.k += words.length;
    return true;
  }
  /** @param {string[]} words */
  expect(...words) {
    if (!this.words(...words)) this.fail(`expected ${words.join(" ")}`);
  }
  /** @param {string} v */
  op(v) {
    if (!isOp(this.peek(), v)) return false;
    this.k++;
    return true;
  }
  end() {
    if (!this.done()) this.fail(`unrecognised text after the statement: ${this.peek()?.raw}`);
  }
  /** An identifier, folded as Postgres does: unquoted ASCII letters to lower case. */
  name() {
    const t = this.peek();
    if (t && escapedName(t)) this.fail(escapedName(t));
    if (t?.type === "ident") {
      this.k++;
      return t.value;
    }
    if (t?.type === "word") {
      this.k++;
      return t.raw.replace(/[A-Z]+/g, (s) => s.toLowerCase());
    }
    return this.fail("expected a name");
  }
  /** A possibly schema-qualified name, as "schema.name" (public when unqualified). */
  qname() {
    const parts = [this.name()];
    while (isOp(this.peek(), ".")) {
      this.k++;
      parts.push(this.name());
    }
    if (parts.length > 3) this.fail("expected a name");
    const [schema, name] = parts.length === 1 ? ["public", parts[0]] : parts.slice(-2);
    return `${schema}.${name}`;
  }
  /** A parenthesised group; returns the tokens inside it. */
  group() {
    const open = this.peek();
    if (!isOp(open, "(")) this.fail("expected (");
    const d = /** @type {DToken} */ (open).depth;
    let k = this.k + 1;
    while (k < this.t.length && !(isOp(this.t[k], ")") && this.t[k].depth === d)) k++;
    if (k >= this.t.length) this.fail("unbalanced parentheses");
    const inner = this.t.slice(this.k + 1, k);
    this.k = k + 1;
    return inner;
  }
  /** A parenthesised list of names. */
  names() {
    const inner = this.group();
    const c = new Cursor(inner, this.kind);
    const out = [c.name()];
    while (c.op(",")) out.push(c.name());
    c.end();
    return out;
  }
  /**
   * Tokens up to (not including) the next token at this statement's depth 0 that `stop` matches,
   * or the end. Takes at least one token.
   * @param {(t: DToken) => boolean} stop
   */
  until(stop) {
    const from = this.k;
    if (this.done()) this.fail("expected an expression");
    this.k++;
    while (!this.done()) {
      const t = /** @type {DToken} */ (this.peek());
      if (t.depth === 0 && stop(t)) break;
      this.k++;
    }
    return this.t.slice(from, this.k);
  }
  rest() {
    if (this.done()) this.fail("expected an expression");
    const out = this.t.slice(this.k);
    this.k = this.t.length;
    return out;
  }
}

/** Splits tokens at commas at their own depth. @param {DToken[]} tokens */
function splitTopCommas(tokens) {
  if (!tokens.length) return [];
  const d = Math.min(...tokens.map((t) => t.depth));
  /** @type {DToken[][]} */
  const parts = [[]];
  for (const t of tokens) {
    if (isOp(t, ",") && t.depth === d) parts.push([]);
    else parts[parts.length - 1].push({ ...t, depth: t.depth - d });
  }
  return parts;
}

// The only functions a DEFAULT or backfill value may call: the ones this schema uses (drizzle's
// defaultNow() and defaultRandom()). Neither has a side effect or reads another row.
const CONSTANT_FUNCTIONS = ["NOW", "GEN_RANDOM_UUID"];
const CONSTANT_WORDS = [
  "TRUE",
  "FALSE",
  "CURRENT_TIMESTAMP",
  "CURRENT_DATE",
  "CURRENT_TIME",
  "LOCALTIMESTAMP",
  "LOCALTIME",
];

/** Strips parentheses that wrap the whole expression. @param {DToken[]} expr */
function unwrap(expr) {
  let e = expr;
  for (;;) {
    try {
      const c = new Cursor(e, "");
      c.group();
      if (!c.done()) return e;
    } catch {
      return e;
    }
    e = e.slice(1, -1);
  }
}

// The only types a `::` cast in a DEFAULT or backfill may name: built-ins (unqualified or in
// pg_catalog) and this schema's own enum (unqualified or in public). A cast to another type (a
// reg* type, a domain) can look up catalog objects or run code on every row.
const CAST_TYPES = new Set(
  (
    "text varchar char bpchar smallint integer int bigint int2 int4 int8 numeric decimal real " +
    "float4 float8 boolean bool uuid date timestamp timestamptz json jsonb"
  ).split(" "),
);
const ENUM_TYPES = new Set(["member_kind"]);

/** Consumes optional `::type` casts, each to an allowed type. @param {Cursor} c */
function casts(c) {
  while (isOp(c.peek(), ":") && isOp(c.peek(1), ":")) {
    c.k += 2;
    const parts = [c.name()];
    while (c.op(".")) parts.push(c.name());
    const [schema, type] = parts.length === 1 ? ["", parts[0]] : parts;
    const ok =
      parts.length <= 2 &&
      ((CAST_TYPES.has(type) && (schema === "" || schema === "pg_catalog")) ||
        (ENUM_TYPES.has(type) && (schema === "" || schema === "public")));
    if (!ok) c.fail(`a cast to ${parts.join(".")} is not allowed`);
    if (isOp(c.peek(), "(")) c.group();
    while (isOp(c.peek(), "[") && isOp(c.peek(1), "]")) c.k += 2;
  }
}

/**
 * Whether an expression is a constant: a literal, NULL, `now()` or `gen_random_uuid()`, with
 * optional parentheses and `::type` casts to CAST_TYPES. Returns `{ nonNull }` for a constant and null for
 * anything else (an operator, another function, a column, a subquery).
 * @param {DToken[]} expr
 * @returns {{ nonNull: boolean } | null}
 */
export function constant(expr) {
  const c = new Cursor(unwrap(expr), "");
  let nonNull = true;
  try {
    if (isOp(c.peek(), "-") || isOp(c.peek(), "+")) {
      c.k++;
      if (c.peek()?.type !== "number") return null;
      c.k++;
    } else if (c.peek()?.type === "number" || c.peek()?.type === "string") {
      if (escapedName(/** @type {Token} */ (c.peek()))) return null;
      c.k++;
    } else if (isWord(c.peek(), ...CONSTANT_WORDS)) c.k++;
    else if (isWord(c.peek(), "NULL")) {
      c.k++;
      nonNull = false;
    } else if (
      isWord(c.peek(), ...CONSTANT_FUNCTIONS) &&
      isOp(c.peek(1), "(") &&
      isOp(c.peek(2), ")")
    )
      c.k += 3;
    else return null;
    casts(c);
    return c.done() ? { nonNull } : null;
  } catch {
    return null;
  }
}

/** Whether an expression is one column (`col` or `table.col`) with optional casts. @param {DToken[]} expr */
function isColumnRef(expr) {
  const c = new Cursor(unwrap(expr), "");
  try {
    c.name();
    if (c.op(".")) c.name();
    casts(c);
    return c.done();
  } catch {
    return false;
  }
}

/**
 * Why a backfill's WHERE is not a predicate on the row itself, or "". It may compare columns and
 * literals with operators, AND, OR, NOT, IN and IS; it may not call a function (any other name
 * followed by `(`, which also covers EXISTS, ANY (…) and ARRAY(…)) or hold a subquery or row lock.
 * @param {DToken[]} expr
 */
function notSameRow(expr) {
  for (let k = 0; k < expr.length; k++) {
    const t = expr[k];
    const grouping = isWord(t, "AND", "OR", "NOT", "IN", "IS");
    if ((t.type === "word" || t.type === "ident") && !grouping && isOp(expr[k + 1], "("))
      return `${t.raw}(…) is a function call or subquery`;
    if (isWord(t, "SELECT", "VALUES", "TABLE", "WITH", "FROM", "RETURNING", "FOR"))
      return `${t.value} reads beyond the row`;
  }
  return "";
}

const COLUMN_CONSTRAINT = [
  "CONSTRAINT",
  "NOT",
  "NULL",
  "CHECK",
  "DEFAULT",
  "GENERATED",
  "UNIQUE",
  "PRIMARY",
  "REFERENCES",
  "COLLATE",
  "DEFERRABLE",
  "INITIALLY",
];
const TABLE_CONSTRAINT = ["CONSTRAINT", "CHECK", "UNIQUE", "PRIMARY", "FOREIGN", "EXCLUDE"];

/**
 * `REFERENCES t [(cols)] [MATCH …] [ON DELETE|UPDATE …]`. Enforces the foreign-key rule: a new
 * foreign key is allowed only on a table created in this migration, and only ON DELETE CASCADE.
 * Any other one (on an existing table, NOT VALID or not, or with another delete action) can make
 * a delete the previous release runs fail, or cascade into rows it relies on.
 * @param {Cursor} c
 * @param {boolean} onNewTable
 */
function foreignKey(c, onNewTable) {
  c.expect("REFERENCES");
  const target = c.qname();
  if (isOp(c.peek(), "(")) c.names();
  if (c.words("MATCH") && !c.words("FULL") && !c.words("SIMPLE") && !c.words("PARTIAL"))
    c.fail("expected a MATCH type");
  let cascade = false;
  while (c.words("ON")) {
    const onDelete = c.words("DELETE");
    if (!onDelete && !c.words("UPDATE")) c.fail("expected ON DELETE or ON UPDATE");
    if (c.words("CASCADE")) cascade ||= onDelete;
    else if (c.words("RESTRICT") || c.words("NO", "ACTION")) continue;
    else if (c.words("SET", "NULL") || c.words("SET", "DEFAULT")) {
      if (isOp(c.peek(), "(")) c.names();
    } else c.fail("expected a referential action");
  }
  if (!onNewTable)
    c.fail(
      `a foreign key on an existing table to ${target} can make the previous release's deletes fail; only a table created in this migration may add one`,
    );
  if (!cascade)
    c.fail(
      `a foreign key to ${target} without ON DELETE CASCADE can make the previous release's deletes fail`,
    );
}

/** `[NOT] DEFERRABLE`, `INITIALLY DEFERRED|IMMEDIATE`, `NOT VALID`, in any order. */
function constraintAttributes(/** @type {Cursor} */ c) {
  for (;;) {
    if (c.words("DEFERRABLE") || c.words("NOT", "DEFERRABLE") || c.words("NOT", "VALID")) continue;
    if (c.words("INITIALLY", "DEFERRED") || c.words("INITIALLY", "IMMEDIATE")) continue;
    return;
  }
}

/**
 * @typedef {{
 *   newTables: Set<string>,
 *   newColumns: Map<string, Set<string>>,
 *   nullForOldWrites: Map<string, Set<string>>,
 * }} Context
 * newTables: created (without IF NOT EXISTS) earlier in this migration, so the previous release
 * never reads or writes them. newColumns: added (without IF NOT EXISTS) earlier in this migration,
 * by table. nullForOldWrites: the new columns a write from the previous release leaves NULL
 * (nullable, no default, not generated; SET DEFAULT on an existing table is rejected, so this
 * stays true): a UNIQUE that includes one of them never rejects such a write.
 */

/** Records a column added in this migration. */
function addColumn(
  /** @type {Context} */ ctx,
  /** @type {string} */ table,
  /** @type {string} */ column,
  /** @type {boolean} */ nullForOld,
) {
  for (const [map, add] of /** @type {const} */ ([
    [ctx.newColumns, true],
    [ctx.nullForOldWrites, nullForOld],
  ])) {
    if (!add) continue;
    if (!map.has(table)) map.set(table, new Set());
    /** @type {Set<string>} */ (map.get(table)).add(column);
  }
}

const SERIAL_TYPES = new Set([
  "smallserial",
  "serial",
  "bigserial",
  "serial2",
  "serial4",
  "serial8",
]);

/** `ADD [COLUMN] [IF NOT EXISTS] name type constraints…` on an existing or new table. */
function addColumnAction(
  /** @type {Cursor} */ c,
  /** @type {string} */ table,
  /** @type {Context} */ ctx,
) {
  c.words("COLUMN");
  const ifNotExists = c.words("IF", "NOT", "EXISTS");
  const column = c.name();
  const type = c.until((t) => isWord(t, ...COLUMN_CONSTRAINT));
  if (!type.every((t) => ["word", "ident", "number", "op"].includes(t.type)))
    c.fail("unrecognised column type");
  if (type.some((t) => t.type === "op" && !".()[],".includes(t.value)))
    c.fail("unrecognised column type");
  const isNew = ctx.newTables.has(table);
  // A serial type is NOT NULL with a nextval() default: the previous release's inserts get values.
  const serial = type.some((t) => SERIAL_TYPES.has(t.value.toLowerCase()));
  let notNull = serial;
  let hasDefault = serial;
  let nonNullDefault = false;
  let identity = false;
  let expression = false;
  /** @type {string[]} */
  const keyed = []; // UNIQUE, which a NULL never violates
  /** @type {string[]} */
  const other = []; // CHECK and PRIMARY KEY, which can reject a write that leaves the column NULL
  while (!c.done()) {
    if (c.words("CONSTRAINT")) c.name();
    else if (c.words("NOT", "NULL")) notNull = true;
    else if (c.words("NULL")) continue;
    else if (c.words("DEFAULT")) {
      // Postgres evaluates the default once per existing row, so it may hold no side effect.
      const value = constant(c.until((t) => isWord(t, ...COLUMN_CONSTRAINT)));
      if (!value)
        c.fail(
          `the DEFAULT of "${column}" must be a literal, NULL, now() or gen_random_uuid(), with optional casts to built-in types`,
        );
      hasDefault = true;
      nonNullDefault = value.nonNull;
    } else if (c.words("GENERATED")) {
      if (isWord(c.peek(), "ALWAYS") && isWord(c.peek(1), "AS") && isOp(c.peek(2), "(")) {
        c.k += 2;
        c.group();
        expression = true;
        hasDefault = true;
        if (!c.words("STORED")) c.words("VIRTUAL");
      } else if (
        c.words("ALWAYS", "AS", "IDENTITY") ||
        c.words("BY", "DEFAULT", "AS", "IDENTITY")
      ) {
        identity = true;
        hasDefault = true;
        if (isOp(c.peek(), "(")) c.group();
      } else c.fail("unrecognised GENERATED clause");
    } else if (c.words("COLLATE")) c.qname();
    else if (isWord(c.peek(), "REFERENCES")) foreignKey(c, isNew);
    else if (c.words("UNIQUE")) {
      if (c.words("NULLS", "NOT", "DISTINCT")) other.push("UNIQUE NULLS NOT DISTINCT");
      else {
        c.words("NULLS", "DISTINCT");
        keyed.push("UNIQUE");
      }
    } else if (c.words("CHECK")) {
      c.group();
      c.words("NO", "INHERIT");
      other.push("CHECK");
    } else if (c.words("PRIMARY", "KEY")) other.push("PRIMARY KEY");
    else {
      const at = c.k;
      constraintAttributes(c);
      if (c.k === at) c.fail(`unrecognised column definition at ${c.peek()?.raw}`);
    }
  }
  const nullForOld = !notNull && !hasDefault;
  if (!ifNotExists) addColumn(ctx, table, column, nullForOld);
  if (isNew) return;
  const kind = "ALTER TABLE ... ADD COLUMN";
  // A sequence fills the column on the previous release's inserts, and its type or options (a
  // MAXVALUE, a later UNIQUE) can make them fail.
  if (serial || identity)
    throw new NotAllowed(
      kind,
      `"${column}" takes ${serial ? "a serial type" : "IDENTITY"}, so the previous release's inserts draw from a new sequence that can make them fail; only a table created in this migration may add one`,
    );
  if (expression)
    throw new NotAllowed(
      kind,
      `a GENERATED expression on "${column}" runs on every existing row and every write of the previous release, and can fail them`,
    );
  if (notNull && !nonNullDefault)
    throw new NotAllowed(
      kind,
      `"${column}" is NOT NULL with no non-null constant DEFAULT, so the previous release's inserts fail`,
    );
  if (other.length)
    throw new NotAllowed(
      kind,
      `${other[0]} on "${column}" can reject the previous release's writes`,
    );
  if (keyed.length && !nullForOld)
    throw new NotAllowed(
      kind,
      `${keyed[0]} on "${column}", which the previous release's writes do not leave NULL, can reject them`,
    );
}

/** `ADD [CONSTRAINT name] CHECK|UNIQUE|PRIMARY KEY|FOREIGN KEY …`. */
function addConstraintAction(
  /** @type {Cursor} */ c,
  /** @type {string} */ table,
  /** @type {Context} */ ctx,
) {
  if (c.words("CONSTRAINT")) c.name();
  const isNew = ctx.newTables.has(table);
  const nullable = ctx.nullForOldWrites.get(table) ?? new Set();
  const reason = (/** @type {string} */ what) =>
    `${what} on existing table ${table} can reject the previous release's writes; only constraints on new tables, or that include a new column the previous release leaves NULL, are allowed`;
  if (c.words("CHECK")) {
    c.group();
    c.words("NO", "INHERIT");
    constraintAttributes(c);
    if (!isNew) throw new NotAllowed("ALTER TABLE ... ADD CHECK", reason("CHECK"));
    return;
  }
  if (c.words("PRIMARY", "KEY")) {
    c.names();
    constraintAttributes(c);
    if (!isNew) throw new NotAllowed("ALTER TABLE ... ADD PRIMARY KEY", reason("PRIMARY KEY"));
    return;
  }
  if (c.words("UNIQUE")) {
    const nullsNotDistinct = c.words("NULLS", "NOT", "DISTINCT");
    if (!nullsNotDistinct) c.words("NULLS", "DISTINCT");
    const cols = c.names();
    const include = c.words("INCLUDE");
    if (include) c.names();
    constraintAttributes(c);
    if (!isNew && (include || nullsNotDistinct || !cols.some((col) => nullable.has(col))))
      throw new NotAllowed("ALTER TABLE ... ADD UNIQUE", reason("UNIQUE"));
    return;
  }
  if (c.words("FOREIGN", "KEY")) {
    c.kind = "ALTER TABLE ... ADD FOREIGN KEY";
    c.names();
    foreignKey(c, isNew);
    constraintAttributes(c);
    return;
  }
  c.fail("unrecognised constraint");
}

// Keywords that name what a statement or action does, for its kind in a failure ("DROP TABLE",
// "CREATE OR REPLACE FUNCTION", "ALTER TABLE ... SET SCHEMA"); names never become part of a kind.
const KIND_WORDS = new Set(
  (
    "ACCESS AGGREGATE ALL ATTACH CAST COLUMN CONSTRAINT CONVERSION DATA DATABASE DEFAULT DOMAIN " +
    "EVENT EXTENSION FOREIGN FROM FUNCTION GENERATED IDENTITY INDEX INHERIT INTO LANGUAGE LOGGED " +
    "MATERIALIZED METHOD NOT NULL OF OPERATOR OR OWNER PARTITION POLICY PROCEDURE PUBLICATION " +
    "REPLACE ROLE ROUTINE RULE SCHEMA SEQUENCE SERVER STATISTICS SUBSCRIPTION TABLE TABLESPACE " +
    "TEMP TEMPORARY TO TRIGGER TYPE UNIQUE UNLOGGED USER VALUE VIEW WRAPPER"
  ).split(" "),
);

/** The leading keywords of a statement or action. @param {Token[]} tokens */
function leadKind(tokens) {
  if (tokens[0]?.type !== "word") return tokens[0]?.raw ?? "";
  const words = [tokens[0].value];
  for (const t of tokens.slice(1, 5)) {
    if (t.type !== "word" || !KIND_WORDS.has(t.value)) break;
    words.push(t.value);
  }
  return words.join(" ");
}

/** One ALTER TABLE action (the text between top-level commas). */
function alterTableAction(
  /** @type {DToken[]} */ action,
  /** @type {string} */ table,
  /** @type {Context} */ ctx,
) {
  const c = new Cursor(action, `ALTER TABLE ... ${leadKind(action)}`);
  if (c.words("ADD")) {
    if (isWord(c.peek(), ...TABLE_CONSTRAINT)) {
      c.kind = "ALTER TABLE ... ADD CONSTRAINT";
      addConstraintAction(c, table, ctx);
    } else {
      c.kind = "ALTER TABLE ... ADD COLUMN";
      addColumnAction(c, table, ctx);
    }
  } else if (c.words("ALTER")) {
    if (isWord(c.peek(), "CONSTRAINT")) c.fail("altering a constraint is not an expand step");
    c.words("COLUMN");
    const column = c.name();
    c.kind = "ALTER TABLE ... ALTER COLUMN";
    if (c.words("DROP", "NOT", "NULL")) {
      /* allowed */
    } else if (c.words("SET", "DEFAULT")) {
      c.rest();
      // A default changes what the previous release's inserts store (and a UNIQUE on a new
      // column relies on them storing NULL), so only a new table may change one.
      if (!ctx.newTables.has(table))
        c.fail(
          `SET DEFAULT on "${column}" of existing table ${table} changes what the previous release's inserts store; only new tables may change a default`,
        );
    } else
      c.fail(
        "only DROP NOT NULL (and SET DEFAULT on a new table) is allowed; other column changes can break the previous release",
      );
  } else if (c.words("DROP", "CONSTRAINT")) {
    c.kind = "ALTER TABLE ... DROP CONSTRAINT";
    c.words("IF", "EXISTS");
    const name = c.name();
    c.words("RESTRICT");
    c.end();
    if (!ctx.newTables.has(table))
      c.fail(
        `dropping "${name}" from existing table ${table} can break the previous release; only constraints on new tables may be dropped`,
      );
  } else c.fail("not a known-safe expand step");
  c.end();
}

/**
 * Checks one statement against the allowlist, updating `ctx` with what it creates. Returns
 * nothing when the statement is allowed; throws NotAllowed otherwise.
 * @param {DToken[]} st
 * @param {Context} ctx
 */
function classifyStatement(st, ctx) {
  const c = new Cursor(st, leadKind(st));
  const notExpand = () => c.fail("not a known-safe expand step");

  if (c.words("CREATE", "TABLE")) {
    const ifNotExists = c.words("IF", "NOT", "EXISTS");
    const table = c.qname();
    const body = c.group();
    c.end();
    body.forEach((t, k) => {
      if (isWord(t, "REFERENCES")) foreignKey(new Cursor(body.slice(k), c.kind), !ifNotExists);
    });
    if (!ifNotExists) ctx.newTables.add(table);
  } else if (c.words("CREATE", "TYPE")) {
    c.qname();
    c.expect("AS");
    if (c.words("ENUM")) {
      const values = c.group();
      if (!splitTopCommas(values).every((v) => v.length === 1 && v[0].type === "string"))
        c.fail("expected a list of enum values");
    } else c.group();
  } else if (c.words("CREATE", "SCHEMA")) {
    c.words("IF", "NOT", "EXISTS");
    c.name();
  } else if (c.words("CREATE", "EXTENSION")) {
    c.kind = "CREATE EXTENSION";
    if (!c.words("IF", "NOT", "EXISTS")) c.fail("only CREATE EXTENSION IF NOT EXISTS is allowed");
    c.name();
    c.words("WITH");
    if (c.words("SCHEMA")) c.name();
    if (c.words("VERSION")) {
      if (c.peek()?.type === "string") c.k++;
      else c.name();
    }
    c.words("CASCADE");
  } else if (isWord(st[0], "CREATE") && (isWord(st[1], "INDEX") || isWord(st[1], "UNIQUE"))) {
    c.words("CREATE");
    const unique = c.words("UNIQUE");
    c.kind = unique ? "CREATE UNIQUE INDEX" : "CREATE INDEX";
    c.expect("INDEX");
    c.words("CONCURRENTLY");
    const ifNotExists = c.words("IF", "NOT", "EXISTS");
    if (ifNotExists || !isWord(c.peek(), "ON")) c.name();
    c.expect("ON");
    c.words("ONLY");
    const table = c.qname();
    const isNew = ctx.newTables.has(table);
    if (c.words("USING")) c.name();
    const keys = c.group();
    if (c.words("INCLUDE")) {
      c.names();
      if (!isNew)
        c.fail(
          `INCLUDE on an index of existing table ${table} can make an index entry too large for the previous release's writes; only plain key columns are allowed there`,
        );
    }
    if (unique && !c.words("NULLS", "NOT", "DISTINCT")) c.words("NULLS", "DISTINCT");
    if (c.words("WITH")) c.group();
    if (c.words("TABLESPACE")) c.name();
    if (c.words("WHERE")) {
      c.rest();
      if (!isNew)
        c.fail(
          `a partial index on existing table ${table} evaluates its WHERE on the previous release's writes; only indexes on plain columns are allowed there`,
        );
    }
    if (unique && !isNew)
      c.fail(
        `a unique index on existing table ${table} can reject the previous release's writes; only non-unique indexes are allowed there`,
      );
    // On an existing table, every key is a plain column: an expression or operator class runs on
    // each of the previous release's writes and can fail them.
    if (!isNew)
      for (const key of splitTopCommas(keys)) {
        const k = new Cursor(key, c.kind);
        k.name();
        if (k.words("COLLATE")) k.qname();
        if (!k.words("ASC")) k.words("DESC");
        if (!k.words("NULLS", "FIRST")) k.words("NULLS", "LAST");
        if (!k.done())
          c.fail(
            `index keys on existing table ${table} must be plain columns (with COLLATE, ASC/DESC, NULLS FIRST/LAST); expressions and operator classes are not allowed`,
          );
      }
  } else if (c.words("ALTER", "TYPE")) {
    c.qname();
    c.kind = "ALTER TYPE";
    if (!c.words("ADD", "VALUE")) c.fail("only ALTER TYPE ... ADD VALUE is allowed");
    c.kind = "ALTER TYPE ... ADD VALUE";
    c.words("IF", "NOT", "EXISTS");
    if (c.peek()?.type !== "string") c.fail("expected an enum value");
    c.k++;
    if (c.words("BEFORE") || c.words("AFTER")) {
      if (c.peek()?.type !== "string") c.fail("expected an enum value");
      c.k++;
    }
  } else if (c.words("ALTER", "TABLE")) {
    c.words("IF", "EXISTS");
    c.words("ONLY");
    const table = c.qname();
    c.op("*");
    const actions = splitTopCommas(st.slice(c.k));
    if (!actions.length) c.fail("expected an action");
    for (const action of actions) {
      if (!action.length) c.fail("empty action");
      alterTableAction(action, table, ctx);
    }
    c.k = st.length;
  } else if (c.words("UPDATE")) {
    // Only `UPDATE [ONLY] t SET new_col = constant-or-column, … [WHERE same-row predicate]`: no
    // alias, FROM, RETURNING, function call or subquery, so a backfill reads and locks only the
    // rows it writes and has no side effect.
    c.words("ONLY");
    const table = c.qname();
    if (!c.words("SET"))
      c.fail("only UPDATE t SET … [WHERE …] is allowed: no alias, FROM or inheritance marker");
    const assignments = c.until((t) => isWord(t, "WHERE"));
    if (c.words("WHERE")) {
      const why = notSameRow(c.rest());
      if (why) c.fail(`the WHERE must test only the row itself: ${why}`);
    }
    const added = ctx.newColumns.get(table) ?? new Set();
    for (const a of splitTopCommas(assignments)) {
      const ac = new Cursor(a, c.kind);
      const col = ac.name();
      if (!ac.op("=")) ac.fail("expected column = value");
      const value = ac.rest();
      if (!added.has(col))
        c.fail(
          `"${col}" was not added by this migration; only backfills of new columns are allowed`,
        );
      if (!constant(value) && !isColumnRef(value))
        c.fail(
          `the value for "${col}" must be a literal, NULL, now(), gen_random_uuid() or a column of the same row, with optional casts to built-in types`,
        );
    }
  } else if (c.words("COMMENT", "ON")) {
    c.until((t) => isWord(t, "IS"));
    c.expect("IS");
    if (c.peek()?.type === "string") c.k++;
    else c.expect("NULL");
  } else notExpand();
  c.end();
  // Names are checked as they are read; this also covers names and strings inside expressions.
  for (const t of st) if (escapedName(t)) c.fail(escapedName(t));
}

/** Line number (1-based) of an offset. @param {string} sql @param {number} offset */
const lineAt = (sql, offset) => {
  let line = 1;
  for (let k = 0; k < offset; k++) if (sql[k] === "\n") line++;
  return line;
};

/**
 * Statements in one migration that are not on the allowlist, and its `-- contract: <reason>`
 * marker lines. Each migration is checked on its own: a table or column from an earlier pending
 * migration counts as existing.
 * @param {string} sql
 */
export function analyzeSql(sql) {
  /** @type {Context} */
  const ctx = { newTables: new Set(), newColumns: new Map(), nullForOldWrites: new Map() };
  /** @type {Finding[]} */
  const findings = [];
  /** @type {LineComment[]} */
  const allComments = [];
  for (const chunk of drizzleChunks(sql)) {
    const { tokens, comments } = tokenize(chunk.text, chunk.offset);
    allComments.push(...comments);
    for (const st of splitStatements(tokens)) {
      try {
        classifyStatement(st, ctx);
      } catch (e) {
        if (!(e instanceof NotAllowed)) throw e;
        const end = st[st.length - 1];
        const text = sql.slice(st[0].start, end.start + end.raw.length).replace(/\s+/g, " ");
        findings.push({
          kind: /** @type {string} */ (e.kind),
          line: lineAt(sql, st[0].start),
          reason: e.message,
          excerpt: text.length > 120 ? `${text.slice(0, 117)}...` : text,
        });
      }
    }
  }
  const contracts = allComments
    .filter((c) => {
      const before = sql.slice(
        Math.max(sql.lastIndexOf("\n", c.start - 1), sql.lastIndexOf("\r", c.start - 1)) + 1,
        c.start,
      );
      return /^\s*$/.test(before) && /^\s*contract\s*:/i.test(c.text);
    })
    .map((c) => ({
      line: lineAt(sql, c.start),
      reason: c.text.replace(/^\s*contract\s*:/i, "").trim(),
    }));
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
  // drizzle runs every journal entry whose `when` is newer than the last applied one, so a repeated
  // tag (or a new entry pointing at an already-applied file) runs that SQL a second time.
  for (const key of ["tag", "idx"]) {
    const seen = new Set();
    for (const e of headEntries) {
      if (seen.has(e[key])) errors.push(`${JOURNAL}: duplicate ${key} ${JSON.stringify(e[key])}.`);
      seen.add(e[key]);
    }
  }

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
    if (base.has(file)) {
      errors.push(
        `${JOURNAL}: new entry ${k} (${entry.tag}) points at ${file}, which the merge base already has; drizzle would run it again.`,
      );
      return;
    }
    const sql = head.get(file);
    if (sql === undefined) {
      errors.push(`${file}: in ${JOURNAL} but missing.`);
      return;
    }

    const prevSnapshotText = prev ? head.get(snapshotPath(prev.tag)) : undefined;
    let analysis;
    try {
      analysis = analyzeSql(sql);
    } catch (e) {
      errors.push(`${file}: could not parse (${/** @type {Error} */ (e).message}).`);
      return;
    }
    const findings = [...analysis.findings];
    const removed = removedEnumValues(
      prev ? prevSnapshotText : JSON.stringify({ enums: {} }),
      head.get(snapshotPath(entry.tag)),
    );
    for (const v of removed)
      findings.push({
        kind: "removed enum value",
        line: 0,
        reason: `the snapshot drops ${v}, which the previous release may still write`,
        excerpt: `snapshot drops ${v}`,
      });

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
        `${file}${f.line ? `:${f.line}` : ""}: ${f.kind}: ${f.reason}. A "-- contract: <reason>" comment line allows it after review.`,
      );
    }
  });

  return {
    errors,
    contracts,
    newMigrations: newEntries.map((/** @type {any} */ e) => e.tag),
  };
}
