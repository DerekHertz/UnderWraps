import { describe, expect, it } from "vitest";
import { seedInput } from "./testSeed";

describe("seedInput", () => {
  it("rejects a kid name the real kid form rejects", () => {
    for (const name of ["", "\t", "   ", "x".repeat(81)]) {
      expect(seedInput.safeParse({ kids: [{ name }] }).success).toBe(false);
    }
  });

  it("trims a kid name as the kid form does", () => {
    expect(seedInput.parse({ kids: [{ name: "\tMaya " }] }).kids[0].name).toBe("Maya");
  });
});
