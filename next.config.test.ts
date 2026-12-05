import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncAgentRulesForDev } from "next/dist/server/lib/app-info-log";
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import config from "./next.config";

// The environment `NODE_ENV=test AUTH_TEST_MODE=1 pnpm build` hands next.config.ts.
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("AUTH_TEST_MODE", "1");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("GIFT_DEV_UI", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("next.config.ts", () => {
  it("fails a production build or server with AUTH_TEST_MODE=1, even when NODE_ENV=test", () => {
    // Review of #40: `NODE_ENV=test AUTH_TEST_MODE=1 pnpm build` succeeded.
    for (const phase of [PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER]) {
      expect(() => config(phase), phase).toThrow(
        "- AUTH_TEST_MODE must not be set in a production build",
      );
    }
  });

  it("keeps test-mode `next dev` working", () => {
    expect(config(PHASE_DEVELOPMENT_SERVER).env).toEqual({ GIFT_PRODUCTION_BUILD: "" });
  });

  it("marks a production build, so the built app keeps test sign-in off", () => {
    vi.stubEnv("AUTH_TEST_MODE", "");
    expect(config(PHASE_PRODUCTION_BUILD).env).toEqual({ GIFT_PRODUCTION_BUILD: "1" });
  });
});

describe("development agent instructions", () => {
  const policy = "# Project policy\n\nUse disposable local data.\n";

  beforeEach(() => {
    vi.stubEnv("AI_AGENT", "codex");
  });

  async function inTemporaryProject(check: (directory: string) => Promise<void>) {
    const directory = await mkdtemp(join(tmpdir(), "gift-agent-rules-"));
    try {
      await check(directory);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  it("keeps project instructions unchanged across development syncs", async () => {
    await inTemporaryProject(async (directory) => {
      const instructions = join(directory, "AGENTS.md");
      await writeFile(instructions, policy);
      for (let sync = 0; sync < 2; sync++) {
        await syncAgentRulesForDev(
          directory,
          config(PHASE_DEVELOPMENT_SERVER).agentRules !== false,
        );
        expect(await readFile(instructions, "utf8")).toBe(policy);
      }
    });
  });

  it("removes previously generated Next rules while preserving project instructions", async () => {
    await inTemporaryProject(async (directory) => {
      const instructions = join(directory, "AGENTS.md");
      await writeFile(instructions, policy);
      await syncAgentRulesForDev(directory, true);
      expect(await readFile(instructions, "utf8")).toContain("<!-- BEGIN:nextjs-agent-rules -->");

      await syncAgentRulesForDev(directory, config(PHASE_DEVELOPMENT_SERVER).agentRules !== false);
      expect(await readFile(instructions, "utf8")).toBe(policy);
    });
  });

  it("does not create instructions in a project without an AGENTS file", async () => {
    await inTemporaryProject(async (directory) => {
      await syncAgentRulesForDev(directory, config(PHASE_DEVELOPMENT_SERVER).agentRules !== false);
      expect(await readdir(directory)).not.toContain("AGENTS.md");
    });
  });
});
