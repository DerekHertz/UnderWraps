import { describe, expect, it } from "vitest";
import { DYES, DYE_NAMES, PATTERNS, PATTERN_NAMES, clothBackground, clothFor } from "./cloth";

// Fixed member ids (uuids, as the database returns them). Their cloths are pinned below: a change
// there re-dresses every person in every family, so it only ever happens on purpose.
const KNOWN = [
  "5b0d6f2e-8c1a-4a7e-9f3d-2e6b1c0a9d84",
  "0f5c2a91-3d4e-4b6f-8a7c-9e1d2b3c4f5a",
  "a3e1c7d2-6b5f-4e8a-9c0d-1f2e3a4b5c6d",
  "ffffffff-ffff-4fff-bfff-ffffffffffff",
  "00000000-0000-4000-8000-000000000000",
];

describe("clothFor", () => {
  it("gives each member the same cloth every time", () => {
    for (const id of KNOWN) {
      const first = clothFor(id);
      for (let i = 0; i < 5; i++) expect(clothFor(id)).toEqual(first);
    }
  });

  it("does not depend on how the id is spelled", () => {
    for (const id of KNOWN) expect(clothFor(id.toUpperCase())).toEqual(clothFor(id));
  });

  it("is pinned: these members keep these cloths", () => {
    expect(KNOWN.map((id) => clothFor(id))).toMatchInlineSnapshot(`
      [
        {
          "dye": "matsu",
          "pattern": "uroko",
        },
        {
          "dye": "ai",
          "pattern": "shippo",
        },
        {
          "dye": "ai",
          "pattern": "ichimatsu",
        },
        {
          "dye": "kaki",
          "pattern": "seigaiha",
        },
        {
          "dye": "beni",
          "pattern": "kanoko",
        },
      ]
    `);
  });

  it("uses every dye and every pattern across a spread of ids", () => {
    const ids = Array.from(
      { length: 400 },
      (_, i) =>
        `${i.toString(16).padStart(8, "0")}-0000-4000-8000-${(i * 7919).toString(16).padStart(12, "0")}`,
    );
    const cloths = ids.map(clothFor);
    expect(new Set(cloths.map((c) => c.dye))).toEqual(new Set(DYE_NAMES));
    expect(new Set(cloths.map((c) => c.pattern))).toEqual(new Set(PATTERN_NAMES));
  });

  it("only ever returns a real dye and pattern", () => {
    for (let i = 0; i < 200; i++) {
      const { dye, pattern } = clothFor(`member-${i}`);
      expect(DYES[dye]).toBeDefined();
      expect(PATTERNS[pattern]).toBeDefined();
    }
  });
});

describe("clothBackground", () => {
  it("paints the dye with its pattern as a data URI, at the given scale", () => {
    const css = clothBackground({ pattern: "kanoko", dye: "matsu" }, 3);
    expect(css.startsWith(`${DYES.matsu.bg} url("data:image/svg+xml,`)).toBe(true);
    expect(css.endsWith(" 0 0/30px 30px")).toBe(true);
  });

  it.each(PATTERN_NAMES)("%s is drawn tone on tone, in the dye's own tint", (pattern) => {
    for (const dye of DYE_NAMES) {
      const css = clothBackground({ pattern, dye });
      const svg = decodeURIComponent(css.slice(css.indexOf(",") + 1, css.lastIndexOf('")')));
      expect(svg).toContain(DYES[dye].fg);
      const colours = new Set(svg.match(/#[0-9a-f]{3,6}\b/gi));
      expect(colours).toEqual(new Set([DYES[dye].bg, DYES[dye].fg]));
    }
  });
});
