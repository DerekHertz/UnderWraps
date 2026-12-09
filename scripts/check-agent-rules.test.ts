import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkAgentRules, isAgentFacing } from "./check-agent-rules-lib.mjs";

const root = join(__dirname, "..");

const judgment = { rules: [{ id: "ui-verify-surface", enforcer: "judgment" }] };
const none = () => false;

describe("isAgentFacing", () => {
  it("reads the agent rule files and skips source, screenshots and the registry", () => {
    expect(isAgentFacing("AGENTS.md")).toBe(true);
    expect(isAgentFacing("CLAUDE.md")).toBe(true);
    expect(isAgentFacing("cos.json")).toBe(true);
    expect(isAgentFacing("README.md")).toBe(true);
    expect(isAgentFacing("docs/deploy.md")).toBe(true);
    expect(isAgentFacing(".claude/skills/verify-gift-app/SKILL.md")).toBe(true);
    expect(isAgentFacing("docs/screenshots/family-home-390.png")).toBe(false);
    expect(isAgentFacing("src/app/page.tsx")).toBe(false);
    expect(isAgentFacing("scripts/agent-rules.json")).toBe(false);
  });
});

describe("checkAgentRules", () => {
  it("fails when the skill says verification is local and AGENTS.md says to smoke a preview", () => {
    const { errors } = checkAgentRules({
      registry: judgment,
      fileExists: none,
      files: [
        {
          path: ".claude/skills/verify-gift-app/SKILL.md",
          text: "<!-- rule: ui-verify-surface = local -->\nnever a deployed app\n",
        },
        {
          path: "AGENTS.md",
          text: "<!-- rule: ui-verify-surface = preview -->\nsmoke test that preview\n",
        },
      ],
    });
    expect(errors).toEqual([
      [
        "ui-verify-surface: conflicting values",
        "  .claude/skills/verify-gift-app/SKILL.md:1: local",
        "  AGENTS.md:1: preview",
      ].join("\n"),
    ]);
  });

  it("passes when every statement of a rule is the same value", () => {
    const { errors } = checkAgentRules({
      registry: judgment,
      fileExists: none,
      files: [
        { path: "AGENTS.md", text: "<!-- rule: ui-verify-surface = local -->\n" },
        {
          path: ".claude/skills/verify-gift-app/SKILL.md",
          text: "<!-- rule: ui-verify-surface = local -->\n",
        },
      ],
    });
    expect(errors).toEqual([]);
  });

  it("fails a stated rule with no registry entry", () => {
    const { errors } = checkAgentRules({
      registry: { rules: [] },
      fileExists: none,
      files: [{ path: "AGENTS.md", text: "<!-- rule: ui-verify-surface = local -->\n" }],
    });
    expect(errors).toEqual(["AGENTS.md:1: rule ui-verify-surface has no enforcer"]);
  });

  it("fails a rule with a blank enforcer, a missing enforcer and a duplicate id", () => {
    const { errors } = checkAgentRules({
      registry: {
        rules: [
          { id: "secrets", enforcer: "" },
          { id: "secrets", enforcer: "judgment" },
          { id: "task-scope" },
          { id: 3 },
        ],
      },
      fileExists: none,
      files: [
        {
          path: "AGENTS.md",
          text: "<!-- rule: secrets = never-expose -->\n<!-- rule: task-scope = within-task -->\n",
        },
      ],
    });
    expect(errors).toEqual([
      "secrets: no enforcer",
      "secrets: registered more than once",
      "task-scope: no enforcer",
      "scripts/agent-rules.json: 3 is not a stable rule id",
    ]);
  });

  it("fails an enforcer path that is not a file, and accepts one that is", () => {
    const present = new Set(["scripts/check-migrations.mjs"]);
    const rule = {
      rules: [{ id: "migrations-backward-compatible", enforcer: "scripts/check-migrations.mjs" }],
    };
    const files = [
      { path: "AGENTS.md", text: "<!-- rule: migrations-backward-compatible = required -->\n" },
    ];
    expect(
      checkAgentRules({ registry: rule, files, fileExists: (path) => present.has(path) }).errors,
    ).toEqual([]);
    expect(
      checkAgentRules({
        registry: {
          rules: [{ id: "migrations-backward-compatible", enforcer: "scripts/missing.mjs" }],
        },
        files,
        fileExists: () => false,
      }).errors,
    ).toEqual(["migrations-backward-compatible: enforcer scripts/missing.mjs does not resolve"]);
    expect(
      checkAgentRules({
        registry: {
          rules: [{ id: "migrations-backward-compatible", enforcer: "../secrets.mjs" }],
        },
        files,
        fileExists: () => true,
      }).errors,
    ).toEqual(["migrations-backward-compatible: enforcer ../secrets.mjs does not resolve"]);
  });

  it("fails a malformed marker and a second value in the same file", () => {
    const { errors } = checkAgentRules({
      registry: judgment,
      fileExists: none,
      files: [
        {
          path: "AGENTS.md",
          text: "<!-- rule: ui-verify-surface = local -->\n<!-- rule: ui-verify-surface = preview -->\n<!-- rule: not a marker -->\n",
        },
      ],
    });
    expect(errors).toEqual([
      "AGENTS.md:3: malformed rule marker",
      [
        "ui-verify-surface: conflicting values",
        "  AGENTS.md:1: local",
        "  AGENTS.md:2: preview",
      ].join("\n"),
    ]);
  });

  it("fails a registered rule that no file states", () => {
    const { errors } = checkAgentRules({
      registry: judgment,
      fileExists: none,
      files: [{ path: "AGENTS.md", text: "No marker here.\n" }],
    });
    expect(errors).toEqual([
      "ui-verify-surface: registered but not stated in an agent-facing file",
    ]);
  });

  it("rejects a registry that is not a rules array", () => {
    expect(checkAgentRules({ registry: {}, files: [], fileExists: none }).errors).toEqual([
      "scripts/agent-rules.json: rules must be an array",
    ]);
  });

  it("the checkout's agent-facing rules agree", () => {
    const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    const files = tracked.filter(isAgentFacing).map((file) => ({
      path: file,
      text: readFileSync(join(root, file), "utf8"),
    }));
    const registry = JSON.parse(readFileSync(join(root, "scripts/agent-rules.json"), "utf8"));
    const { errors } = checkAgentRules({
      registry,
      files,
      fileExists: (rel) => {
        const full = join(root, rel);
        return existsSync(full) && statSync(full).isFile();
      },
    });
    expect(errors).toEqual([]);
  });
});
