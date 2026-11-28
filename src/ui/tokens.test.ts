import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DYES, DYE_NAMES, headerWash, overlay } from "./cloth/cloth";
import { contrastRatio } from "./contrast";
import { REDUCED_MS, SHEET_MS, UNWRAP_MS } from "./motion";

// Read the real theme file, so the test checks what ships, not a copy of it.
const theme = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
const [light, dark] = theme.split("@media (prefers-color-scheme: dark)");

function token(name: string, block = light): string {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`--${name} is not defined in theme.css`);
  return match[1].trim();
}

/** A colour in dark mode: its dark override, or the fixed value when it has none. */
function darkToken(name: string): string {
  return dark.includes(`--${name}:`) ? token(name, dark) : token(name);
}

/** Every text-on-background pair the components use, in DESIGN.md's palette. */
const TEXT_PAIRS: Array<[text: string, background: string, use: string]> = [
  ["ink", "ground", "body and headings on the page"],
  ["ink", "surface", "body and headings in panels"],
  ["ink", "sunk", "the chosen segment's neighbours, quiet-button hover"],
  ["ink-soft", "ground", "secondary text on the page (7:1 in DESIGN.md)"],
  ["ink-soft", "surface", "secondary text in panels"],
  ["ink-soft", "sunk", "segmented options, disabled buttons"],
  ["on-primary", "primary", "primary button, the 'you're getting' chip"],
  ["berry", "surface", "errors, the active tab"],
  ["berry", "ground", "top-wish stars and errors on the page"],
  ["berry", "berry-wash", "a notice in berry"],
  ["pine", "surface", "success text"],
  ["pine", "ground", "success text on the page"],
  ["night-ink", "white", "on-cloth buttons, others' state chips"],
  ["white", "night-ink", "your state chip"],
  ["white", "night", "titles on the night sky"],
  ["white", "sky-low", "the lightest point of the night sky"],
];

describe("design tokens", () => {
  it.each(TEXT_PAIRS)("%s on %s meets AA 4.5:1 in light mode (%s)", (text, background) => {
    const ratio = contrastRatio(token(`color-${text}`), token(`color-${background}`));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it.each(TEXT_PAIRS)("%s on %s meets AA 4.5:1 in dark mode (%s)", (text, background) => {
    const ratio = contrastRatio(darkToken(`color-${text}`), darkToken(`color-${background}`));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it("holds DESIGN.md's colours", () => {
    expect(token("color-ground")).toBe("#eef1f6");
    expect(token("color-surface")).toBe("#ffffff");
    expect(token("color-sunk")).toBe("#e2e6ee");
    expect(token("color-ink")).toBe("#141a36");
    expect(token("color-ink-soft")).toBe("#485070");
    expect(token("color-line")).toBe("#d6dbe7");
    expect(token("color-night")).toBe("#131a3d");
    expect(token("color-berry")).toBe("#a3262d");
    expect(token("color-pine")).toBe("#1f5a41");
    expect(token("color-ground", dark)).toBe("#0c1024");
    expect(token("color-surface", dark)).toBe("#161b38");
    expect(token("color-sunk", dark)).toBe("#0f1430");
    expect(token("color-ink", dark)).toBe("#eef1f9");
    expect(token("color-ink-soft", dark)).toBe("#a9b1d0");
    expect(token("color-line", dark)).toBe("#2b3259");
    expect(token("color-berry", dark)).toBe("#f08f92");
    expect(token("color-pine", dark)).toBe("#8fd0ad");
  });

  it("every dye token matches the cloth system", () => {
    for (const dye of DYE_NAMES) {
      expect(token(`color-dye-${dye}`)).toBe(DYES[dye].bg);
      expect(token(`color-dye-${dye}-tint`)).toBe(DYES[dye].fg);
    }
  });

  it("controls are never pills", () => {
    expect(token("radius-control")).toBe("11px");
    expect(token("radius-chip")).toBe("7px");
    expect(token("radius-panel")).toBe("18px");
    expect(theme).not.toMatch(/--radius-pill/);
  });

  it("JavaScript motion constants match the CSS duration tokens", () => {
    expect(token("duration-unwrap")).toBe(`${UNWRAP_MS}ms`);
    expect(token("duration-sheet")).toBe(`${SHEET_MS}ms`);
    expect(token("duration-reduced")).toBe(`${REDUCED_MS}ms`);
    expect(UNWRAP_MS).toBe(600);
    expect(REDUCED_MS).toBeLessThanOrEqual(150);
  });
});

describe("white text on every dye's cloth header", () => {
  // The wash (src/ui/shell.css .band-cloth) is opaque and darkened at the top and bottom, and most
  // see-through at its middle stop. The lightest pixel anywhere in the band is that middle stop over
  // a line of the pattern, which is drawn in the dye's own tint: if white beats 4.5:1 there, it
  // beats it everywhere in the band.
  it.each(DYE_NAMES)("%s: at least 4.5:1 at the lightest point of the header", (dye) => {
    const { bg, fg } = DYES[dye];
    const { top, mid, bottom } = headerWash(dye);
    expect(contrastRatio("#ffffff", overlay(bg, fg, mid / 100))).toBeGreaterThanOrEqual(4.5);
    // The opaque ends: the dye mixed with black.
    expect(contrastRatio("#ffffff", overlay(bg, "#000000", top / 100))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", overlay(bg, "#000000", bottom / 100))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("keeps DESIGN.md's 80% middle wherever that already clears 4.5:1", () => {
    const mids = Object.fromEntries(DYE_NAMES.map((d) => [d, headerWash(d).mid]));
    expect(mids).toMatchInlineSnapshot(`
      {
        "ai": 80,
        "azuki": 80,
        "beni": 80,
        "fuji": 84,
        "kaki": 87,
        "karashi": 92,
        "matsu": 80,
        "nando": 80,
        "sumi": 80,
      }
    `);
    for (const dye of DYE_NAMES) {
      const { bg, fg } = DYES[dye];
      const atDesign = contrastRatio("#ffffff", overlay(bg, fg, 0.8));
      if (atDesign >= 4.5) expect(mids[dye]).toBe(80);
      else
        expect(contrastRatio("#ffffff", overlay(bg, fg, (mids[dye] - 1) / 100))).toBeLessThan(4.5);
    }
  });
});
