import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

/**
 * The demo is public and signed out, so nothing it loads may reach real data: this walks every
 * module /demo loads at runtime, from the page and from the root layout that wraps it, and checks
 * that none is in the database or auth layer, a server action, a data query, or a database or
 * session package. It parses each file with TypeScript (as src/perf/cache-safety.test.ts does), so
 * it follows static imports, re-exports, literal dynamic `import()` and `require()`, in .ts, .tsx,
 * .js and .jsx alike; type-only imports are erased at build time, so it skips them.
 */

const SRC = path.resolve(__dirname, "..");
const ENTRIES = [path.join("app", "demo", "page.tsx"), path.join("app", "layout.tsx")];

const FORBIDDEN_DIRS = ["db", "auth"];
const FORBIDDEN_FILES = /[\\/](actions|queries|store|tabData|current)\.[cm]?[jt]sx?$/;
const FORBIDDEN_PACKAGES = [
  "drizzle-orm",
  "pg",
  "@electric-sql/pglite",
  "next-auth",
  "@auth/drizzle-adapter",
  "server-only",
  "next/headers",
];

const CODE = /\.[cm]?[jt]sx?$/;
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

/** An import list that names only types (`import { type A, type B }`), which the build drops. */
function onlyTypes(clause: ts.ImportClause): boolean {
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  return (
    !clause.name &&
    named !== undefined &&
    ts.isNamedImports(named) &&
    named.elements.length > 0 &&
    named.elements.every((element) => element.isTypeOnly)
  );
}

/** The modules a source file loads at runtime, in source order. */
function runtimeSpecifiers(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause || !onlyTypes(node.importClause))
        found.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const named = node.exportClause;
      const typesOnly =
        node.isTypeOnly ||
        (named !== undefined &&
          ts.isNamedExports(named) &&
          named.elements.length > 0 &&
          named.elements.every((element) => element.isTypeOnly));
      if (!typesOnly) found.push(node.moduleSpecifier.text);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      !node.isTypeOnly &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      found.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require");
      const [first] = node.arguments;
      if (loads && first && ts.isStringLiteralLike(first)) found.push(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function isFile(candidate: string): boolean {
  return existsSync(candidate) && statSync(candidate).isFile();
}

function resolveLocal(src: string, from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join(src, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  // "./x.js" may name x.ts, as TypeScript allows.
  const stem = base.replace(/\.[cm]?jsx?$/, "");
  for (const candidate of [
    base,
    ...EXTENSIONS.map((ext) => `${base}${ext}`),
    ...EXTENSIONS.map((ext) => `${stem}${ext}`),
    ...EXTENSIONS.map((ext) => path.join(base, `index${ext}`)),
  ]) {
    if (isFile(candidate)) return candidate;
  }
  // CSS and other assets have extensions and resolve as themselves above; anything else is missing.
  throw new Error(`can't resolve ${specifier} from ${from}`);
}

function walk(src: string, entries: string[]) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = entries.map((entry) => path.join(src, entry));
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!CODE.test(file)) continue;
    for (const specifier of runtimeSpecifiers(file, readFileSync(file, "utf8"))) {
      const local = resolveLocal(src, file, specifier);
      if (local) queue.push(local);
      else packages.add(specifier);
    }
  }
  const rel = (f: string) => path.relative(src, f).replaceAll(path.sep, "/");
  const all = [...files];
  return {
    files: all.map(rel),
    forbiddenFiles: all
      .filter(
        (f) =>
          FORBIDDEN_DIRS.some((dir) => f.startsWith(path.join(src, dir) + path.sep)) ||
          FORBIDDEN_FILES.test(f) ||
          (CODE.test(f) && /^\s*["']use server["']/m.test(readFileSync(f, "utf8"))),
      )
      .map(rel),
    forbiddenPackages: [...packages].filter((p) => FORBIDDEN_PACKAGES.includes(p)),
  };
}

describe("the demo's imports", () => {
  const { files, forbiddenFiles, forbiddenPackages } = walk(SRC, ENTRIES);

  it("walks the demo and the root layout", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "app/demo/page.tsx",
        "app/layout.tsx",
        "demo/DemoApp.tsx",
        "demo/state.ts",
      ]),
    );
  });

  it("loads nothing from the database or auth layer, and no server action, query or store", () => {
    expect(forbiddenFiles).toEqual([]);
  });

  it("loads no database or session package", () => {
    expect(forbiddenPackages).toEqual([]);
  });
});

describe("the import walk", () => {
  it("skips type-only imports and keeps the rest", () => {
    const source = [
      `import type { MemberId } from "@/db/ids";`,
      `import { type Kid, type Other } from "@/kids/store";`,
      `import { claimItem, type Result } from "@/claims/actions";`,
      `import Link from "next/link";`,
      `import "./globals.css";`,
      `export { thing } from "./thing";`,
      `export type { Only } from "./only";`,
      `export { type AlsoOnly } from "./also-only";`,
      `export * from "./all";`,
      `const lazy = () => import("./lazy");`,
      `const old = require("./old");`,
      `const computed = (name: string) => import(name);`,
    ].join("\n");
    expect(runtimeSpecifiers("example.tsx", source)).toEqual([
      "@/claims/actions",
      "next/link",
      "./globals.css",
      "./thing",
      "./all",
      "./lazy",
      "./old",
    ]);
  });

  describe("catches a forbidden module however far down it is", () => {
    const src = mkdtempSync(path.join(tmpdir(), "gift-demo-imports-"));
    afterAll(() => rmSync(src, { recursive: true, force: true }));
    const put = (file: string, source: string) => {
      mkdirSync(path.dirname(path.join(src, file)), { recursive: true });
      writeFileSync(path.join(src, file), source);
    };
    // entry.tsx loads lib/mid.js only through a dynamic import; mid.js loads lib/deep.jsx, which
    // reaches the database. The type-only import of auth/current is erased, so it isn't followed.
    put("app/entry.tsx", `export async function load() {\n  return import("@/lib/mid.js");\n}\n`);
    put("lib/mid.js", `export { deep } from "./deep";\nexport const pg = () => require("pg");\n`);
    put(
      "lib/deep.jsx",
      `import { db } from "@/db/index";\nexport const deep = () => <p>{String(db)}</p>;\n`,
    );
    put("lib/types.ts", `import type { Viewer } from "@/auth/current";\nexport type V = Viewer;\n`);
    put("db/index.ts", `export const db = 1;\n`);
    put("auth/current.ts", `export type Viewer = { id: string };\n`);
    put(
      "app/typed.tsx",
      `import type { V } from "@/lib/types";\nexport const x: V | null = null;\n`,
    );

    it("through a dynamic import, a .js re-export and a .jsx file", () => {
      const walked = walk(src, ["app/entry.tsx"]);
      expect(walked.files).toEqual(
        expect.arrayContaining(["app/entry.tsx", "lib/mid.js", "lib/deep.jsx", "db/index.ts"]),
      );
      expect(walked.forbiddenFiles).toEqual(["db/index.ts"]);
      expect(walked.forbiddenPackages).toEqual(["pg"]);
    });

    it("but not through a type-only import", () => {
      const walked = walk(src, ["app/typed.tsx"]);
      expect(walked.files).toEqual(["app/typed.tsx"]);
      expect(walked.forbiddenFiles).toEqual([]);
    });
  });

  it("would catch the app's own list page", () => {
    expect(
      walk(SRC, [path.join("app", "members", "[memberId]", "page.tsx")]).forbiddenFiles,
    ).not.toEqual([]);
  });
});
