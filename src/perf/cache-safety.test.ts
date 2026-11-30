import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Claim redaction holds only while every response is rendered for the person asking (#9, #75).
// Nothing in the app caches rendered output or read data on the server, or anywhere shared: each
// page reads the session and the database on every request, and React's cache() only dedupes reads
// inside one render. A server cache (`use cache`, unstable_cache, a cached fetch) could hand one
// viewer's wishes or claims to another, or show an owner a claim.
//
// One cache is allowed, by Derek's decision (#97): the four tabs' data, each in a
// `"use cache: private"` function in src/app/tabData.ts. Next never stores those on the server or
// a CDN; the viewer's own browser keeps what the server rendered for them, for the session, so a
// tab shows at once and the tap's request brings what changed. Every write the viewer makes drops
// it (refreshTabs), and so does a session change (SessionKey). These checks pin exactly that: any
// other cache, a longer client cache for every route, or a full prefetch of a list needs its own
// case in review, then an update here.

const ROOT = join(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "src");

/** A path from the repo root with forward slashes, the same on every OS. */
function repoPath(file: string): string {
  return relative(ROOT, file).split("\\").join("/");
}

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
        pattern.test(line) ? [`${repoPath(file)}:${i + 1}: ${line.trim()}`] : [],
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

/**
 * Every `"use cache…"` directive in one file's syntax, as `file: function: directive`: at the top
 * of the file (`(module)`), or at the top of a function's body.
 */
function cacheDirectives(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const prologue = (statements: ts.NodeArray<ts.Statement>, where: string) => {
    for (const statement of statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
      if (statement.expression.text.startsWith("use cache")) {
        found.push(`${file}: ${where}: ${statement.expression.text}`);
      }
    }
  };
  prologue(tree.statements, "(module)");
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body)) {
      const name =
        "name" in node && node.name && ts.isIdentifier(node.name) ? node.name.text : "(anonymous)";
      prologue(node.body.statements, name);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function appCacheDirectives(): string[] {
  return sourceFiles(SRC).flatMap((file) =>
    cacheDirectives(repoPath(file), readFileSync(file, "utf8")),
  );
}

/** The tabs' private caches (#97), and the only file allowed to hold any. */
const TAB_DATA = "src/app/tabData.ts";
const TABS = ["familyTab", "myListTab", "shoppingTab", "accountTab"];

function appCacheRisks(): string[] {
  return sourceFiles(SRC).flatMap((file) => cacheRisks(repoPath(file), readFileSync(file, "utf8")));
}

describe("no cache shares one viewer's data with another", () => {
  it("caches nothing on the server: the only caches are the tabs' private ones", () => {
    expect(appCacheDirectives()).toEqual(
      TABS.map((name) => `${TAB_DATA}: ${name}: use cache: private`),
    );
    expect(matches(/["']use cache(?!: private["'])/)).toEqual([]);
    expect(matches(/\b(unstable_cache|revalidatePath|revalidateTag)\b/)).toEqual([]);
    expect(matches(/force-cache/)).toEqual([]);
  });

  it("gives each tab's cache the same lifetime and tag, and reads the session inside it", () => {
    const source = readFileSync(join(ROOT, TAB_DATA), "utf8");
    for (const name of TABS) {
      const body = source.slice(source.indexOf(`export async function ${name}()`));
      expect(body, name).toMatch(
        /^export async function \w+\(\) \{\n {2}"use cache: private";\n {2}cacheLife\(\{ stale: TAB_STALE_SECONDS \}\);\n {2}cacheTag\(VIEWER_TABS_TAG\);\n {2}return inViewerCache\(/,
      );
    }
    // cacheLife and cacheTag only there; updateTag only in refreshTabs().
    const elsewhere = (pattern: RegExp, file: string) =>
      matches(pattern).filter((m) => !m.startsWith(`${file}:`));
    expect(elsewhere(/\b(cacheLife|cacheTag)\b/, TAB_DATA)).toEqual([]);
    expect(elsewhere(/\bupdateTag\b/, "src/perf/tabCache.ts")).toEqual([]);
  });

  it("uses each tab's cache on that tab only", () => {
    const users = (name: string) =>
      matches(new RegExp(`\\b${name}\\(`))
        .filter((m) => !m.startsWith(`${TAB_DATA}:`))
        .map((m) => m.slice(0, m.indexOf(":")));
    expect(users("familyTab")).toEqual(["src/app/page.tsx"]);
    expect(users("myListTab")).toEqual(["src/app/my-list/MyListScreen.tsx"]);
    expect(users("shoppingTab")).toEqual(["src/app/shopping/page.tsx"]);
    expect(users("accountTab")).toEqual(["src/app/account/page.tsx"]);
  });

  it("drops the browser's cached tabs after every write", () => {
    // refresh() in a server action keeps prefetched data in the browser: a write would show on
    // the page it was made on, but not on a tab opened from the cache afterwards.
    expect(matches(/\brefresh\b.*"next\/cache"/)).toEqual([]);
    // Every action module that opens the database, but link previews: they write only a rate
    // limit's count, which no tab shows.
    const writers = sourceFiles(SRC).filter((file) => {
      const source = readFileSync(file, "utf8");
      return (
        /^["']use server["']/.test(source) &&
        /from "@\/db"/.test(source) &&
        repoPath(file) !== "src/links/actions.ts"
      );
    });
    expect(writers.map(repoPath).sort()).toEqual([
      "src/account/actions.ts",
      "src/claims/actions.ts",
      "src/drafts/actions.ts",
      "src/family/actions.ts",
      "src/items/actions.ts",
      "src/kids/actions.ts",
      "src/lists/testSeedAction.ts",
    ]);
    for (const file of writers) {
      expect(readFileSync(file, "utf8"), repoPath(file)).toMatch(/refreshTabs\(\)/);
    }
  });

  it("prefetches only each route's App Shell: a tab's includes its private data", () => {
    // partialPrefetching (next.config.ts) prefetches each route's App Shell, which for a tab
    // includes its private cache. A full prefetch would carry a member's list, claims and all, as
    // it was when the link scrolled into view.
    expect(appCacheRisks()).toEqual([]);
  });

  it("keeps the client from reusing other routes' dynamic data across navigations", () => {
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

  it.each([
    ["a module directive", `"use cache";\nexport async function a() {}`, "(module): use cache"],
    ["a function directive", `async function a() {\n  "use cache";\n}`, "a: use cache"],
    [
      "a private one in an arrow, after another directive",
      `const a = async () => {\n  "use strict";\n  "use cache: private";\n};`,
      "(anonymous): use cache: private",
    ],
    [
      "a remote one",
      `export async function b() {\n  "use cache: remote";\n}`,
      "b: use cache: remote",
    ],
  ])("finds %s", (_what, source, found) => {
    expect(cacheDirectives("sample.ts", source)).toEqual([`sample.ts: ${found}`]);
  });

  it("ignores a string that isn't a directive", () => {
    expect(cacheDirectives("sample.ts", `async function a() {\n  f();\n  "use cache";\n}`)).toEqual(
      [],
    );
  });

  it("lets prefetch={false} and other `next` options through", () => {
    expect(cacheRisks("sample.tsx", `<Link href="/x" prefetch={false} />`)).toEqual([]);
    expect(cacheRisks("sample.tsx", `fetch(url, { next: { tags: [] } });`)).toEqual([]);
  });
});
