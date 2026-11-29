import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Claim redaction holds only while every response is rendered for the person asking (#9, #75).
// Nothing in the app caches rendered output or read data across requests: each page reads the
// session and the database on every request, and React's cache() only dedupes reads inside one
// render. These checks keep it that way. A server cache (`use cache`, unstable_cache, a cached
// fetch) could hand one viewer's wishes or claims to another, or show an owner a claim; a longer
// client cache for dynamic data, or a full prefetch of a list, could show a giver a gift as still
// open after someone else claimed it. Adding any of them needs a per-viewer key, invalidation on
// every claim and wish write, and a test that proves both: make that case in review, then
// update this file.

const ROOT = join(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Each line of app code matching `pattern`, as `file:line: text`. */
function matches(pattern: RegExp): string[] {
  return sourceFiles(SRC).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, i) =>
        pattern.test(line) ? [`${relative(ROOT, file)}:${i + 1}: ${line.trim()}`] : [],
      ),
  );
}

/** The name a property or JSX attribute is written with, when it is a plain one. */
function nameOf(name: ts.Node): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

/**
 * The places in one file's syntax that prefetch per-viewer data or cache it on the server, as
 * `file:line: text`. Syntax, not lines, so `<Link prefetch>` (true) and a `next: { revalidate }`
 * over several lines are caught too.
 */
function cacheRisks(file: string, source: string): string[] {
  // The script kind comes from the file's extension: a .ts file parsed as TSX reads a generic arrow
  // (`<T>(x: T) => x`) as a JSX tag, and everything after it is lost to parse errors.
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const flag = (node: ts.Node) => {
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    found.push(`${file}:${line + 1}: ${node.getText(tree).replace(/\s+/g, " ")}`);
  };
  const visit = (node: ts.Node) => {
    // <Link prefetch>, prefetch={true}, prefetch="auto" or "full": only prefetch={false} is safe.
    if (ts.isJsxAttribute(node) && nameOf(node.name) === "prefetch") {
      const value = node.initializer;
      const off =
        value && ts.isJsxExpression(value) && value.expression?.kind === ts.SyntaxKind.FalseKeyword;
      if (!off) flag(node);
    }
    // router.prefetch(...)
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "prefetch"
    ) {
      flag(node);
    }
    // fetch(url, { next: { revalidate } }), however it is spread over lines.
    if (
      ts.isPropertyAssignment(node) &&
      nameOf(node.name) === "next" &&
      ts.isObjectLiteralExpression(node.initializer) &&
      node.initializer.properties.some((p) => p.name && nameOf(p.name) === "revalidate")
    ) {
      flag(node);
    }
    // export const prefetch / revalidate: a segment's own prefetch or cache setting.
    if (
      ts.isVariableStatement(node) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const declaration of node.declarationList.declarations) {
        const name = nameOf(declaration.name);
        if (name === "prefetch" || name === "revalidate") flag(declaration);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function appCacheRisks(): string[] {
  return sourceFiles(SRC).flatMap((file) =>
    cacheRisks(relative(ROOT, file), readFileSync(file, "utf8")),
  );
}

describe("no cache shares one viewer's data with another", () => {
  it("has no server cache of rendered output or reads", () => {
    expect(matches(/["']use cache\b/)).toEqual([]);
    expect(matches(/\b(unstable_cache|cacheLife|cacheTag)\b/)).toEqual([]);
    expect(matches(/force-cache/)).toEqual([]);
  });

  it("prefetches only the shared shell of a route, never its per-viewer data", () => {
    // partialPrefetching (next.config.ts) prefetches each route's static shell. A full prefetch
    // would carry a list's claims as they were when the link scrolled into view.
    expect(appCacheRisks()).toEqual([]);
  });

  it("keeps the client from reusing dynamic data across navigations", () => {
    const config = readFileSync(join(ROOT, "next.config.ts"), "utf8");
    // staleTimes.dynamic stays at its default, 0: every navigation asks the server again.
    expect(config).not.toMatch(/staleTimes/);
    expect(config).toMatch(/partialPrefetching:\s*true/);
  });
});

describe("the scan", () => {
  it.each([
    ["a shorthand full prefetch", `<Link href="/x" prefetch>x</Link>`],
    ["prefetch={true}", `<Link href="/x" prefetch={true} />`],
    ['prefetch="auto"', `<Link href="/x" prefetch="auto" />`],
    ["a router prefetch", `router.prefetch("/x");`],
    ["a cached fetch on one line", `fetch(url, { next: { revalidate: 60 } });`],
    [
      "a cached fetch over lines",
      `fetch(url, {
  next: {
    revalidate: 60,
  },
});`,
    ],
    ["a segment prefetch setting", `export const prefetch = "full";`],
    ["a segment revalidate setting", `export const revalidate = 60;`],
  ])("catches %s", (_what, source) => {
    expect(cacheRisks("sample.tsx", source)).toHaveLength(1);
  });

  it("reads a .ts file as TypeScript, so a generic arrow doesn't hide what follows it", () => {
    const source = `const first = <T>(items: T[]) => items[0];
export function load(url: string) {
  return fetch(url, { next: { revalidate: 60 } });
}`;
    expect(cacheRisks("sample.ts", source)).toEqual(["sample.ts:3: next: { revalidate: 60 }"]);
  });

  it("lets prefetch={false} and other `next` options through", () => {
    expect(cacheRisks("sample.tsx", `<Link href="/x" prefetch={false} />`)).toEqual([]);
    expect(cacheRisks("sample.tsx", `fetch(url, { next: { tags: [] } });`)).toEqual([]);
  });
});
