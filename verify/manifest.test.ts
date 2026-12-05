import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { journeyProblems, journeyStepIds, STEPS, stepAt, stepsNotRun } from "./manifest";

const journey = readFileSync(new URL("./journey.spec.ts", import.meta.url), "utf8");
const ids = STEPS.map((s) => s.id);

describe("verify/manifest.ts", () => {
  it("has each step id once", () => {
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("matches the journey's step calls, in order", () => {
    expect(journeyStepIds(journey)).toEqual(ids);
    expect(journeyProblems(journeyStepIds(journey))).toEqual([]);
  });

  it("rejects a journey with two steps swapped", () => {
    const swapped = [ids[1], ids[0], ...ids.slice(2)];
    expect(journeyProblems(swapped)).toEqual([
      `journey step 1 is "${ids[1]}", but verify/manifest.ts lists "${ids[0]}" there`,
      `journey step 2 is "${ids[0]}", but verify/manifest.ts lists "${ids[1]}" there`,
    ]);
  });

  it("rejects a journey that drops a step", () => {
    expect(journeyProblems(ids.slice(0, -1))).toEqual([
      `journey never calls step ${ids.length} "${ids.at(-1)}"`,
    ]);
  });

  it("rejects a step the manifest doesn't list", () => {
    expect(journeyProblems([...ids, "brand-new"])).toEqual([
      `journey step ${ids.length + 1} "brand-new" is not in verify/manifest.ts (it lists ${ids.length})`,
    ]);
  });

  it("rejects a step called twice", () => {
    expect(journeyProblems([ids[0], ids[0]])).toContain(`step "${ids[0]}" is called twice`);
  });

  it("finds step calls however they are wrapped", () => {
    const source =
      'await step("sign-in", ann, async () => {});\nawait step(\n  "claim",\n  ben,\n);';
    expect(journeyStepIds(source)).toEqual(["sign-in", "claim"]);
  });

  it("counts single-quoted and template literal ids, never commented-out or quoted calls", () => {
    const source = [
      '// await step("fake-comment", ann, run);',
      '/* step("fake-block", ann, run); */',
      "const note = 'step(\"fake-string\", ann, run)';",
      "await step('sign-in', ann, run);",
      "await step(`claim`, ben, run);",
    ].join("\n");
    expect(journeyStepIds(source)).toEqual(["sign-in", "claim"]);
  });

  it("rejects a computed step id so the manifest guard cannot silently omit it", () => {
    expect(() => journeyStepIds("await step(id, ann, run)")).toThrow("must use a literal id");
  });

  it("gives the recorder each step's title and blocking flag", () => {
    const n = ids.indexOf("owner-view-no-claims") + 1;
    expect(stepAt(n, "owner-view-no-claims")).toMatchObject({ n, blocking: false });
    expect(stepAt(1, "sign-in")).toEqual({
      n: 1,
      id: "sign-in",
      title: "Ann signs in",
      blocking: true,
    });
    expect(() => stepAt(1, "claim")).toThrow('journey step 1 is "claim"');
  });

  it("lists the steps a short run never reached", () => {
    expect(stepsNotRun(ids)).toEqual([]);
    expect(stepsNotRun(ids.slice(0, -2))).toEqual([
      { n: ids.length - 1, id: ids.at(-2) },
      { n: ids.length, id: ids.at(-1) },
    ]);
  });
});
