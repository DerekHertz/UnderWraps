import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The demo is public and signed out, so nothing it loads may reach real data: this walks every
 * module /demo imports at runtime (type-only imports are erased, so they're skipped) and checks
 * that none is in the database or auth layer, a server action, a data query, or a database or
 * session package.
 */

const SRC = path.resolve(__dirname, "..");
const ENTRY = path.join(SRC, "app", "demo", "page.tsx");

const FORBIDDEN_DIRS = ["db", "auth"].map((dir) => path.join(SRC, dir) + path.sep);
const FORBIDDEN_FILES = /[\\/](actions|queries|store|tabData|current)\.tsx?$/;
const FORBIDDEN_PACKAGES = [
  "drizzle-orm",
  "pg",
  "@electric-sql/pglite",
  "next-auth",
  "@auth/drizzle-adapter",
  "server-only",
  "next/headers",
];

const IMPORT = /(?:^|\n)\s*(import|export)\s+(type\s+)?(?:([^'";]*?)\s+from\s+)?["']([^"']+)["']/g;

/** The modules a source file loads at runtime: everything but `import type` and all-`type` lists. */
function runtimeSpecifiers(source: string): string[] {
  const found: string[] = [];
  for (const [, , typeOnly, clause, specifier] of source.matchAll(IMPORT)) {
    if (typeOnly) continue;
    const named = clause?.trim().match(/^\{([\s\S]*)\}$/);
    if (named) {
      const parts = named[1]
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 0 && parts.every((p) => p.startsWith("type "))) continue;
    }
    found.push(specifier);
  }
  return found;
}

function resolveLocal(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  // CSS and other assets have extensions and resolve as themselves above; anything else is missing.
  throw new Error(`can't resolve ${specifier} from ${from}`);
}

function walk(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
      const local = resolveLocal(file, specifier);
      if (local) queue.push(local);
      else packages.add(specifier);
    }
  }
  return { files: [...files], packages: [...packages] };
}

describe("the demo's imports", () => {
  const { files, packages } = walk(ENTRY);
  const rel = (f: string) => path.relative(SRC, f).replaceAll(path.sep, "/");

  it("walks the demo itself", () => {
    expect(files.map(rel)).toEqual(
      expect.arrayContaining(["app/demo/page.tsx", "demo/DemoApp.tsx", "demo/state.ts"]),
    );
  });

  it("loads nothing from the database or auth layer", () => {
    expect(files.filter((f) => FORBIDDEN_DIRS.some((dir) => f.startsWith(dir))).map(rel)).toEqual(
      [],
    );
  });

  it("loads no server action, data query or store", () => {
    expect(files.filter((f) => FORBIDDEN_FILES.test(f)).map(rel)).toEqual([]);
    const serverCode = files.filter(
      (f) => /\.tsx?$/.test(f) && /^\s*["']use server["']/m.test(readFileSync(f, "utf8")),
    );
    expect(serverCode.map(rel)).toEqual([]);
  });

  it("loads no database or session package", () => {
    expect(packages.filter((p) => FORBIDDEN_PACKAGES.includes(p))).toEqual([]);
  });
});

describe("runtimeSpecifiers", () => {
  it("skips type-only imports and keeps the rest", () => {
    const source = [
      `import type { MemberId } from "@/db/ids";`,
      `import { type Kid, type Other } from "@/kids/store";`,
      `import { claimItem, type Result } from "@/claims/actions";`,
      `import Link from "next/link";`,
      `import "./globals.css";`,
      `export { thing } from "./thing";`,
      `export type { Only } from "./only";`,
    ].join("\n");
    expect(runtimeSpecifiers(source)).toEqual([
      "@/claims/actions",
      "next/link",
      "./globals.css",
      "./thing",
    ]);
  });

  it("would catch the app's own list page", () => {
    const { files } = walk(path.join(SRC, "app", "members", "[memberId]", "page.tsx"));
    expect(files.some((f) => FORBIDDEN_DIRS.some((dir) => f.startsWith(dir)))).toBe(true);
  });
});
