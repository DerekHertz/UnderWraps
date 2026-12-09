import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const pkg: { packageManager?: string } = JSON.parse(readFileSync(`${root}package.json`, "utf8"));

describe("lockfile", () => {
  it("tracks pnpm-lock.yaml", () => {
    expect(tracked).toContain("pnpm-lock.yaml");
  });

  it("tracks no npm, yarn or bun lockfile", () => {
    const other = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?)$/;
    expect(tracked.filter((p) => other.test(p))).toEqual([]);
  });

  it("names pnpm in packageManager, if set", () => {
    if (pkg.packageManager !== undefined) expect(pkg.packageManager).toMatch(/^pnpm@/);
  });
});
