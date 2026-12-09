import ts from "typescript";

const DIRECTIVE =
  /^(eslint|global |globals |exported |@ts-|prettier-ignore|v8 ignore|c8 ignore|istanbul |@vitest-environment|\/ <reference|#(end)?region)/;

// Only decoration ("----------"), or a title with decoration on both sides ("---- Title ----").
// Punctuation inside prose ("gift_###", "### Local setup") is not a banner.
const BANNER = /^([-=*#_~+/])\1{2,}$|^([-=*#_~+/])\2{2,}\s+\S.*\s([-=*#_~+/])\3{2,}$/;
const DECORATION = /^([-=*#_~+/])\1{2,}$/;

// TODO(owner), Note (x) and FIXME(x) parse as calls but are prose.
const TAG = /^(TODO|FIXME|NOTE|XXX|HACK)\s*\(/i;

// A whole comment line that introduces example code.
const EXAMPLE_HEADING =
  /^(?:(?:examples?|example usage|usage|for example|for instance):|e\.g\.:?)$/i;

const CODE_STATEMENTS = new Set([
  ts.SyntaxKind.VariableStatement,
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.ExportAssignment,
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.ReturnStatement,
  ts.SyntaxKind.ThrowStatement,
]);

const CODE_EXPRESSIONS = new Set([
  ts.SyntaxKind.CallExpression,
  ts.SyntaxKind.AwaitExpression,
  ts.SyntaxKind.NewExpression,
]);

function isCodeStatement(statement) {
  if (CODE_STATEMENTS.has(statement.kind)) return true;
  if (!ts.isExpressionStatement(statement)) return false;
  const { expression } = statement;
  if (CODE_EXPRESSIONS.has(expression.kind)) return true;
  return (
    ts.isBinaryExpression(expression) &&
    expression.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    expression.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  );
}

export function looksLikeCode(text) {
  const source = text.trim();
  if (!/[;{})\]]$/.test(source)) return false;
  const { diagnostics } = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve },
    fileName: "comment.tsx",
  });
  if (diagnostics?.length) return false;
  const file = ts.createSourceFile("comment.tsx", source, ts.ScriptTarget.Latest, false);
  return file.statements.length > 0 && file.statements.every(isCodeStatement);
}

function commentText(comment) {
  if (comment.type === "Line") return comment.value;
  return withoutExamples(
    comment.value
      .split("\n")
      .map((line) => line.replace(/^\s*\*?/, ""))
      .join("\n"),
  );
}

// An @example tag at the start of a line runs to the next line-start block tag or the end.
function withoutExamples(text) {
  return text.replace(/^\s*@example\b[\s\S]*?(?=^\s*@\w|(?![\s\S]))/gm, "");
}

function isDirective(comment) {
  return DIRECTIVE.test(comment.value.trim());
}

function lineRuns(comments) {
  const runs = [];
  for (const comment of comments) {
    const last = runs.at(-1)?.at(-1);
    const continues =
      last &&
      comment.type === "Line" &&
      last.type === "Line" &&
      comment.loc.start.line === last.loc.end.line + 1 &&
      comment.loc.start.column === last.loc.start.column;
    if (continues) runs.at(-1).push(comment);
    else runs.push([comment]);
  }
  return runs;
}

function codeEnd(texts, start) {
  for (let end = start; end < texts.length && !TAG.test(texts[end]); end++) {
    if (looksLikeCode(texts.slice(start, end + 1).join("\n"))) return end;
  }
  return -1;
}

// The code-looking lines directly under an example heading, up to the first prose line.
function exampleLines(run) {
  const texts = run.map((comment) => commentText(comment).trim());
  const examples = new Set();
  let index = 0;
  while (index < texts.length) {
    if (!EXAMPLE_HEADING.test(texts[index++])) continue;
    for (let end = codeEnd(texts, index); end !== -1; end = codeEnd(texts, index)) {
      for (; index <= end; index++) examples.add(run[index]);
    }
  }
  return examples;
}

/** @type {import("eslint").Rule.RuleModule} */
const noCommentedOutCode = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: { code: "Commented-out code: delete it; git keeps the history." },
  },
  create(context) {
    return {
      Program() {
        const comments = context.sourceCode
          .getAllComments()
          .filter((comment) => !isDirective(comment) && !comment.value.startsWith("*"));
        for (const whole of lineRuns(comments)) {
          const examples = exampleLines(whole);
          const run = whole.filter(
            (comment) => !examples.has(comment) && !TAG.test(commentText(comment).trim()),
          );
          if (run.length === 0) continue;
          if (looksLikeCode(run.map(commentText).join("\n"))) {
            context.report({ loc: run[0].loc, messageId: "code" });
            continue;
          }
          if (run.length === 1) continue;
          for (const comment of run) {
            if (looksLikeCode(commentText(comment))) {
              context.report({ loc: comment.loc, messageId: "code" });
            }
          }
        }
      },
    };
  },
};

function isNotice(line) {
  const text = line.replace(/^([-=*#_~+/])\1{2,}\s+|\s+([-=*#_~+/])\2{2,}$/g, "");
  return /SPDX-License-Identifier:/.test(text) || /^Copyright (\(c\)|©|\d{4}\b)/i.test(text);
}

// A licence notice's own paragraph and the decoration lines directly around it.
function noticeLines(lines) {
  const notice = new Set();
  const prose = (index) => Boolean(lines[index]) && !BANNER.test(lines[index]);
  const frame = (index) => DECORATION.test(lines[index] ?? "");
  lines.forEach((line, index) => {
    if (!isNotice(line)) return;
    let start = index;
    let end = index;
    while (prose(start - 1)) start--;
    while (prose(end + 1)) end++;
    while (frame(start - 1)) start--;
    while (frame(end + 1)) end++;
    for (let at = start; at <= end; at++) notice.add(at);
  });
  return notice;
}

/** @type {import("eslint").Rule.RuleModule} */
const noBannerComments = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      banner: "Banner comment: split the file or let the code's names carry the sections.",
    },
  },
  create(context) {
    return {
      Program() {
        const comments = context.sourceCode
          .getAllComments()
          .filter((comment) => !isDirective(comment));
        for (const run of lineRuns(comments)) {
          const lines = run.flatMap((comment) =>
            commentText(comment)
              .split("\n")
              .map((line) => ({ comment, text: line.trim() })),
          );
          const notice = noticeLines(lines.map(({ text }) => text));
          const reported = new Set();
          lines.forEach(({ comment, text }, index) => {
            if (notice.has(index) || reported.has(comment) || !BANNER.test(text)) return;
            reported.add(comment);
            context.report({ loc: comment.loc, messageId: "banner" });
          });
        }
      },
    };
  },
};

const plugin = {
  meta: { name: "comments" },
  rules: {
    "no-commented-out-code": noCommentedOutCode,
    "no-banner-comments": noBannerComments,
  },
};

export default plugin;
