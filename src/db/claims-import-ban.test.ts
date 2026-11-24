import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// The repo's real ESLint config, run on code as if it lived outside src/db.
const eslint = new ESLint();
const probe = "src/app/probe.ts";

// Loading the Next/TypeScript config takes seconds; do it once, up front.
beforeAll(() => eslint.calculateConfigForFile(probe), 60_000);

async function restrictedImportErrors(code: string) {
  const [result] = await eslint.lintText(code, { filePath: probe });
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports").length;
}

describe("ESLint ban on importing the claims table outside src/db", () => {
  it.each([
    `import { claims } from "@/db/schema";`,
    `import { claims } from "@/db/schema.js";`,
    `import { claims as c } from "../db/schema";`,
    `import * as schema from "@/db/schema";`,
    `import * as schema from "@/db/schema.js";`,
    `export { claims } from "@/db/schema.js";`,
  ])("rejects %s", async (code) => {
    expect(await restrictedImportErrors(code)).toBe(1);
  });

  it.each([
    `import { items, members } from "@/db/schema.js";`,
    `import { claimsVisibleTo } from "@/db/claims";`,
  ])("allows %s", async (code) => {
    expect(await restrictedImportErrors(code)).toBe(0);
  });
});
