import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

// The repo's real ESLint config, run on code as if it lived outside src/db.
const eslint = new ESLint();
const probe = "src/app/probe.ts";

// Every JS/TS module extension an importer can have. The ban must reach all of
// them, not just the TypeScript ones.
const IMPORTER_EXTENSIONS = ["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts"];

// Loading the Next/TypeScript config takes seconds; do it once, up front.
beforeAll(() => eslint.calculateConfigForFile(probe), 60_000);

async function restrictedImportErrors(code: string, filePath = probe) {
  const [result] = await eslint.lintText(code, { filePath });
  const fatal = result.messages.filter((m) => m.fatal);
  expect(fatal, `${filePath} failed to parse`).toEqual([]);
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports").length;
}

describe("ESLint ban on importing the claims tables outside src/db", () => {
  it.each([
    `import { claims } from "@/db/schema";`,
    `import { claims } from "@/db/schema.js";`,
    `import { claims as c } from "../db/schema";`,
    `import { claimContributors } from "@/db/schema";`,
    `export { claimContributors as c } from "../db/schema.js";`,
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

  it.each(IMPORTER_EXTENSIONS)("applies to .%s importers", async (ext) => {
    const filePath = `src/app/probe.${ext}`;
    expect(await eslint.isPathIgnored(filePath)).toBe(false);
    expect(await restrictedImportErrors(`export { claims } from "@/db/schema.js";`, filePath)).toBe(
      1,
    );
    expect(await restrictedImportErrors(`export { items } from "@/db/schema.js";`, filePath)).toBe(
      0,
    );
  });
});

describe("ESLint ban on importing the off-list gifts table (DER-90)", () => {
  it.each([
    `import { offListGifts } from "@/db/schema";`,
    `import { offListGifts as g } from "../db/schema.js";`,
    `export { offListGifts } from "@/db/schema";`,
    `import * as schema from "@/db/schema";`,
  ])("rejects %s outside src/db and src/off-list", async (code) => {
    expect(await restrictedImportErrors(code)).toBe(1);
  });

  it("reports each hidden table named in one import", async () => {
    const both = `import { claims, offListGifts } from "@/db/schema";`;
    expect(await restrictedImportErrors(both)).toBe(2);
  });

  it("lets src/off-list import it, and nothing else hidden", async () => {
    const filePath = "src/off-list/probe.ts";
    const offList = `import { offListGifts } from "@/db/schema";`;
    expect(await restrictedImportErrors(offList, filePath)).toBe(0);
    expect(await restrictedImportErrors(`import { claims } from "@/db/schema";`, filePath)).toBe(1);
  });

  it("keeps it out of src/claims, which may still import the claims tables", async () => {
    const filePath = "src/claims/probe.ts";
    const offList = `import { offListGifts } from "@/db/schema";`;
    expect(await restrictedImportErrors(offList, filePath)).toBe(1);
    expect(await restrictedImportErrors(`import { claims } from "@/db/schema";`, filePath)).toBe(0);
  });

  it("allows the read path", async () => {
    const readPath = `import { offListGiftsVisibleTo } from "@/db/off-list-gifts";`;
    expect(await restrictedImportErrors(readPath)).toBe(0);
  });
});
