import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The app is called Under Wraps (#65). Its old working name, gift-app, stays only where a person
// never reads it as the product's name: the repo, the package and the Vercel project, and so the
// URLs and paths built from them. Everything a person can see is checked here: every source file
// under src/ (pages, metadata, the manifest), public/, the README and the docs.
const root = join(__dirname, "..", "..");

const OLD_NAME = /gift[\s_-]?app/i;
// Names of things, not of the product: the GitHub repo, the Vercel URL, the verify skill's folder,
// and process-wide registry keys in code (src/db) that no one reads.
const ALLOWED = [
  /Symbol\.for\("gift-app\.[\w.-]+"\)/g,
  /DerekHertz\/gift-app/g,
  /gift-app(?:-tan)?\.vercel\.app/g,
  /\.claude\/skills\/verify-gift-app/g,
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

// Every extension Next's file conventions accept for code and metadata (pages, routes, manifest,
// robots, sitemap, icon and Open Graph generators), plus styles, docs and static text.
const TEXT = /\.([mc]?[jt]sx?|css|md|svg|json|webmanifest|txt|html|xml)$/;
const scanned = [
  ...files(join(root, "src")).filter((f) => TEXT.test(f) && !/\.test\.[mc]?[jt]sx?$/.test(f)),
  ...files(join(root, "public")).filter((f) => TEXT.test(f)),
  ...[join(root, "README.md")].filter(existsSync),
  ...(existsSync(join(root, "docs")) ? files(join(root, "docs")) : []).filter((f) =>
    f.endsWith(".md"),
  ),
];

describe("the old name is gone from everything users see (#65)", () => {
  it("scans the app's source, public files, README and docs", () => {
    expect(scanned.length).toBeGreaterThan(100);
  });

  it.each(scanned.map((f) => relative(root, f).replaceAll("\\", "/")))("%s", (file) => {
    let text = readFileSync(join(root, file), "utf8");
    for (const allowed of ALLOWED) text = text.replace(allowed, "");
    const lines = text.split("\n").filter((line) => OLD_NAME.test(line));
    expect(lines, `"gift-app" in ${file}`).toEqual([]);
  });
});
