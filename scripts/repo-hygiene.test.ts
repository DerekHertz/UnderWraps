import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const tracked = git(["ls-files", "-z"]).split("\0").filter(Boolean);
const segments = (path: string) => path.split("/");
const basename = (path: string) => segments(path).at(-1) ?? "";
const untrackHelp = (paths: string[]) =>
  `Stop tracking:\n${paths.map((p) => `  ${p}`).join("\n")}\nRun: git --literal-pathspecs rm --cached -- <each path, quoted for your shell>`;

/** Rule line from .gitignore, or an error that says how to ignore `path`. */
const ignoreRule = (path: string) => {
  try {
    return git(["check-ignore", "-v", "--no-index", path]);
  } catch (error) {
    const failed = error as { status?: number };
    if (failed.status === 1) {
      throw new Error(
        `${path} is not ignored by .gitignore. Add a pattern that ignores it. A pattern starting with ! re-includes the file; only .env.example should be re-included.`,
      );
    }
    throw error;
  }
};

describe("repo hygiene", () => {
  it("tracks nothing under .agents/", () => {
    const found = tracked.filter((p) => segments(p).includes(".agents"));
    expect(found, untrackHelp(found)).toEqual([]);
  });

  it("tracks no HANDOFF.md", () => {
    expect(tracked.filter((p) => basename(p) === "HANDOFF.md")).toEqual([]);
  });

  it("tracks no .env file except .env.example", () => {
    const found = tracked.filter(
      (p) => basename(p).startsWith(".env") && basename(p) !== ".env.example",
    );
    expect(found, `${untrackHelp(found)}\nOnly .env.example may stay tracked.`).toEqual([]);
  });

  it("tracks nothing under .next/", () => {
    expect(tracked.filter((p) => segments(p).includes(".next"))).toEqual([]);
  });

  it.each([".agents/notes.md", "HANDOFF.md", ".env", ".env.local", ".env.production.local"])(
    ".gitignore ignores %s",
    (path) => {
      const rule = ignoreRule(path);
      expect(
        rule,
        `Expected a positive rule from the root .gitignore to ignore ${path}, but git check-ignore returned: ${rule.trim()}`,
      ).toMatch(/^\.gitignore:\d+:[^!\t]/);
    },
  );
});
