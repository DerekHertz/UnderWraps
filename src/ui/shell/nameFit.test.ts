import { describe, expect, it } from "vitest";
import { nameFit, nameWidth } from "./nameFit";

/** A phone's title line (390px less 18px gutters) and the display size there, in px. */
const PHONE = { line: 354, h1: 34 };

describe("nameWidth", () => {
  it("is a short name's own width, on one line or two", () => {
    // "Ann": A 0.774 + n 0.632 + n 0.632, and the browser's rounding.
    expect(nameWidth("Ann", 1)).toBeCloseTo(2.038 * 1.02, 2);
    expect(nameWidth("Ann", 2)).toBeCloseTo(nameWidth("Ann", 1), 5);
  });

  it("breaks a name after its spaces and hyphens, at the narrowest line that fits", () => {
    const name = "Alexandra Montgomery-Williams";
    // Two lines: "Alexandra" over "Montgomery-Williams" (narrower than "Alexandra Montgomery-").
    expect(nameWidth(name, 2)).toBeCloseTo(10.936 * 1.02, 2);
    expect(nameWidth(name, 1)).toBeCloseTo(16.193 * 1.02, 2);
  });

  it("sets a name that wraps to three lines on a phone just small enough for two", () => {
    const name = "Alexandra Montgomery-Williams";
    expect(PHONE.line / PHONE.h1).toBeLessThan(nameWidth(name, 2));
    expect(PHONE.line / nameWidth(name, 2)).toBeGreaterThan(30);
  });

  it("fits an 80-character name in two lines at 15px or more on a phone (below the CSS floor)", () => {
    const name = "Bartholomew Featherstonehaugh-Worthington of the Old Mill Road in Little Snoring";
    expect(name).toHaveLength(80);
    expect(PHONE.line / nameWidth(name, 2)).toBeGreaterThanOrEqual(15);
  });

  it("keeps a word whole, unless it is longer than a phone's line at 20px", () => {
    expect(nameWidth("Montgomery-Williams", 2)).toBeCloseTo(6.646 * 1.02, 2);
    expect(nameWidth("m".repeat(40), 2)).toBeCloseTo(20 * 0.92 * 1.02, 2);
    expect(PHONE.line / nameWidth("m".repeat(80), 2)).toBeGreaterThan(9);
  });
});

describe("nameFit", () => {
  it("gives the title box both widths", () => {
    expect(nameFit("Ann")).toEqual({ "--name-em-2": 2.079, "--name-em-1": 2.079 });
  });
});
