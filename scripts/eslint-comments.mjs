import ts from "typescript";

const DIRECTIVE =
  /^(eslint|global |globals |exported |@ts-|prettier-ignore|v8 ignore|c8 ignore|istanbul |@vitest-environment|\/ <reference|#(end)?region)/;

// Only decoration ("----------"), or a title with decoration on both sides ("---- Title ----").
// Punctuation inside prose ("gift_###", "### Local setup") is not a banner.
const BANNER = /^([-=*#_~+/])\1{2,}$|^([-=*#_~+/])\2{2,}\s+\S.*\s([-=*#_~+/])\3{2,}$/;

const LICENCE = /SPDX-License-Identifier|Copyright/;

// TODO(owner), FIXME(x) and NOTE(x) parse as calls but are prose.
const TAG = /^(TODO|FIXME|NOTE|XXX|HACK)\(/;

// Lines after one of these, in the same run of line comments, are an example, not dead code.
const LEAD_IN = /^(e\.g\.|i\.e\.|for (example|instance)\b|examples?\b|(example )?usage\b)/i;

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

// An @example section runs to the next block tag or the end of the comment.
function withoutExamples(text) {
  return text.replace(/@example\b[\s\S]*?(?=^\s*@\w|(?![\s\S]))/gm, "");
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
          const leadIn = whole.findIndex((comment) => LEAD_IN.test(commentText(comment).trim()));
          const run = (leadIn === -1 ? whole : whole.slice(0, leadIn)).filter(
            (comment) => !TAG.test(commentText(comment).trim()),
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
          if (run.some((comment) => LICENCE.test(comment.value))) continue;
          for (const comment of run) {
            const lines = commentText(comment)
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean);
            if (lines.some((line) => BANNER.test(line))) {
              context.report({ loc: comment.loc, messageId: "banner" });
            }
          }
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
