import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const tracked = git(["ls-files", "-z"]).split("\0").filter(Boolean);
const segments = (path: string) => path.split("/");
const basename = (path: string) => segments(path).at(-1) ?? "";

describe("repo hygiene", () => {
  it("tracks nothing under .agents/", () => {
    expect(tracked.filter((p) => segments(p).includes(".agents"))).toEqual([]);
  });

  it("tracks no HANDOFF.md", () => {
    expect(tracked.filter((p) => basename(p) === "HANDOFF.md")).toEqual([]);
  });

  it("tracks no .env file except .env.example", () => {
    expect(
      tracked.filter((p) => basename(p).startsWith(".env") && basename(p) !== ".env.example"),
    ).toEqual([]);
  });

  it("tracks nothing under .next/", () => {
    expect(tracked.filter((p) => segments(p).includes(".next"))).toEqual([]);
  });

  it.each([".agents/notes.md", "HANDOFF.md"])(".gitignore ignores %s", (path) => {
    expect(git(["check-ignore", "-v", "--no-index", path])).toMatch(/^\.gitignore:\d+:[^!\t]/);
  });
});
