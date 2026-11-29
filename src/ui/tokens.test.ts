import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DYES, DYE_NAMES, headerWash, overlay } from "./cloth/cloth";
import { contrastRatio } from "./contrast";
import { FIELD, FIELD_INPUT } from "./Field";
import { OPEN_AFTER_MS, REDUCED_MS, SHEET_MS, UNTIE_MS } from "./motion";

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

/**
 * Each rule in shell.css for text on the cloth header or the night sky (the brand bar, desktop
 * links, the band's own text), with its effective opacity and the translucent wash it lays behind
 * the text, if any. A state such as `.desk-nav a:hover` inherits what it doesn't set from its base
 * rule `.desk-nav a`. Pseudo-elements and the pattern layer draw no text and are left out.
 */
function clothTextRules() {
  const shell = readFileSync(new URL("./shell.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const rules = [...shell.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    decls: Object.fromEntries(
      [...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]),
    ),
  }));
  const own = (selector: string, prop: string) =>
    rules.findLast((r) => r.selector === selector && prop in r.decls)?.decls[prop];
  const onCloth = rules.filter(
    (r) =>
      /^\.(appbar|desk-nav|band|brand)\b/.test(r.selector) &&
      !r.selector.includes("::") &&
      !r.selector.includes(".weave") &&
      ("opacity" in r.decls || "background" in r.decls || "color" in r.decls),
  );
  return onCloth.map(({ selector }) => {
    const base = selector.replace(/(:[\w-]+|\[[^\]]+\])+$/, "");
    const opacity = Number(own(selector, "opacity") ?? own(base, "opacity") ?? 1);
    const background = own(selector, "background");
    const wash = background?.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
    return {
      selector,
      opacity,
      wash: wash
        ? {
            rgb: `#${wash
              .slice(1, 4)
              .map((c) => Number(c).toString(16).padStart(2, "0"))
              .join("")}`,
            alpha: Number(wash[4]),
          }
        : null,
    };
  });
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
  ["on-berry", "berry", "selected text (globals.css ::selection)"],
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

  // A placeholder ("https://", "0.00") is text too. Left to the browser it is the input's ink at
  // half strength, 3.3:1 on white; each input style names its colour, checked here on the surface.
  it.each([
    ["FIELD", FIELD],
    ["FIELD_INPUT", FIELD_INPUT],
  ])("%s's placeholder meets AA 4.5:1 on the surface in light and dark mode", (_, classes) => {
    const color = classes.match(/(?:^|\s)placeholder:text-([\w-]+)/)?.[1];
    expect(color, "the placeholder colour").toBeDefined();
    expect(contrastRatio(token(`color-${color}`), token("color-surface"))).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrastRatio(darkToken(`color-${color}`), darkToken("color-surface")),
    ).toBeGreaterThanOrEqual(4.5);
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
    expect(token("duration-untie")).toBe(`${UNTIE_MS}ms`);
    expect(token("duration-open-after")).toBe(`${OPEN_AFTER_MS}ms`);
    expect(token("duration-sheet")).toBe(`${SHEET_MS}ms`);
    expect(token("duration-reduced")).toBe(`${REDUCED_MS}ms`);
    // DESIGN.md "The untie": clip-path over 0.5s, the wish opens after 380ms.
    expect(UNTIE_MS).toBe(500);
    expect(OPEN_AFTER_MS).toBe(380);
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

  // The brand bar and band text sit on the same cloth (and on the night sky). A rule that fades the
  // text (`opacity`) or lays a translucent wash behind it changes the colours that meet, so each one
  // in shell.css is checked as composited, over the lightest and the opaque ends of every dye's
  // header and every stop of the sky, with the tokens of light mode and of dark mode.
  describe.each([
    ["light", token],
    ["dark", darkToken],
  ] as const)("text in shell.css as composited, %s mode", (_mode, read) => {
    const grounds = [
      ...DYE_NAMES.flatMap((dye) => {
        const bg = read(`color-dye-${dye}`);
        const fg = read(`color-dye-${dye}-tint`);
        const { top, mid, bottom } = headerWash(dye);
        return [
          [`${dye} middle`, overlay(bg, fg, mid / 100)],
          [`${dye} top`, overlay(bg, "#000000", top / 100)],
          [`${dye} bottom`, overlay(bg, "#000000", bottom / 100)],
        ];
      }),
      ...["night", "sky-top", "sky-mid", "sky-low"].map((sky) => [sky, read(`color-${sky}`)]),
    ];
    it.each(clothTextRules())("$selector (opacity $opacity, wash $wash)", (rule) => {
      const ratios = Object.fromEntries(
        grounds.map(([name, ground]) => {
          const under = rule.wash ? overlay(rule.wash.rgb, ground, rule.wash.alpha) : ground;
          const text = overlay(read("color-white"), under, rule.opacity);
          return [name, Math.round(contrastRatio(text, under) * 1000) / 1000];
        }),
      );
      const below = Object.fromEntries(Object.entries(ratios).filter(([, r]) => r < 4.5));
      expect(below, `${rule.selector} under 4.5:1`).toEqual({});
    });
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

describe("state chips on every dye", () => {
  // DESIGN.md: every wrap state has a text chip, so meaning never rests on the cloth alone, and the
  // chip has to read wherever it lands. A chip sits on a bundle's mat or flap, in any of the nine
  // dyes, over the dye itself or a line of its tint. Each chip's background is laid over each of
  // those and its text checked against the result, in both modes, for both chips: someone else's
  // (the chip colour) and yours (night ink, white text). The backgrounds must be opaque #rrggbb
  // tokens: a translucent chip would let the cloth through and fail here.
  const chip = readFileSync(new URL("./StateChip.tsx", import.meta.url), "utf8");

  it("StateChip paints with the tokens checked here", () => {
    expect(chip).toContain('"bg-night-ink text-white');
    expect(chip).toContain('"bg-chip text-chip-ink"');
  });

  const VARIANTS = [
    ["someone else's", "chip", "chip-ink"],
    ["yours", "night-ink", "white"],
  ] as const;

  describe.each([
    ["light", token],
    ["dark", darkToken],
  ] as const)("%s mode", (_mode, read) => {
    it.each(
      VARIANTS.flatMap(([name, bg, ink]) =>
        DYE_NAMES.flatMap((dye) => [
          [name, dye, "dye", bg, ink, `color-dye-${dye}`],
          [name, dye, "tint", bg, ink, `color-dye-${dye}-tint`],
        ]),
      ),
    )("%s chip on %s (its %s): AA 4.5:1", (_name, _dye, _part, bg, ink, under) => {
      expect(read(`color-${bg}`)).toMatch(/^#[0-9a-f]{6}$/i);
      const ground = overlay(read(`color-${bg}`), read(under), 1);
      expect(contrastRatio(read(`color-${ink}`), ground)).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("text selection", () => {
  it("globals.css selects text in on-berry on berry, the pair checked above", () => {
    const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    const rule = globals.match(/::selection\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("background: var(--color-berry)");
    expect(rule).toContain("color: var(--color-on-berry)");
  });
});

/**
 * Faded white text on the welcome screens' night sky (sign-in, start your family, the invite):
 * `opacity-NN` on a line of text there, composited over every stop of the sky in both modes.
 */
describe("faded text on the night sky", () => {
  const files = ["../app/sign-in/page.tsx", "../app/page.tsx", "./WelcomeLayout.tsx"];
  const faded = files.flatMap((file) =>
    [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/\bopacity-(\d+)\b/g)].map(
      (m) => [file, Number(m[1]) / 100] as const,
    ),
  );

  it("finds the faded lines", () => {
    expect(faded.length).toBeGreaterThanOrEqual(3);
  });

  it.each(
    faded.flatMap(([file, alpha]) =>
      ["night", "sky-top", "sky-mid", "sky-low"].flatMap((sky) =>
        (["light", "dark"] as const).map((mode) => [file, alpha, sky, mode] as const),
      ),
    ),
  )("%s: white at %s on %s (%s mode) meets AA 4.5:1", (_file, alpha, sky, mode) => {
    const ground = (mode === "light" ? token : darkToken)(`color-${sky}`);
    const text = overlay(token("color-white"), ground, alpha);
    expect(contrastRatio(text, ground)).toBeGreaterThanOrEqual(4.5);
  });
});

/**
 * Focus rings (WCAG 2.2 SC 1.4.11 and 2.4.7): every ring is at least 3:1 against what it is drawn
 * on. Berry on the page, panels and the segmented track, wherever they are; white on the cloth
 * headers and the sky (`--ring` on shell.css `.band` and `.appbar`); and the opened wish's Close, which
 * floats on the cloth or the photo, in berry framed by the surface colour on both sides.
 */
describe("focus rings", () => {
  const globals = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const shell = readFileSync(new URL("./shell.css", import.meta.url), "utf8");
  const bundle = readFileSync(new URL("./bundle/bundle.css", import.meta.url), "utf8");

  it("the rings are the colours checked here", () => {
    expect(globals).toMatch(
      /:focus-visible\s*\{\s*outline: 3px solid var\(--ring, var\(--color-berry\)\);/,
    );
    expect(shell).toMatch(/\.band\s*\{\s*--ring: var\(--color-white\);/);
    expect(shell).toMatch(/\.appbar\s*\{\s*--ring: var\(--color-white\);/);
    // Every light surface puts the berry ring back, even inside a band.
    const light = globals.match(/:where\(([^)]*)\)\s*\{\s*--ring: var\(--color-berry\);/)?.[1];
    for (const surface of [".sheet", ".sheet-ground", ".bg-surface", ".bg-ground", ".bg-sunk"]) {
      expect(light?.split(/,\s*/)).toContain(surface);
    }
    const close = bundle.match(/\.opened-x:focus-visible\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(close).toContain("outline: 3px solid var(--color-berry)");
    expect(close).toMatch(/0 0 0 7px var\(--color-surface\)/);
  });

  describe.each([
    ["light", token],
    ["dark", darkToken],
  ] as const)("%s mode", (_mode, read) => {
    it.each(["ground", "surface", "sunk"])("berry ring on %s: 3:1", (under) => {
      expect(contrastRatio(read("color-berry"), read(`color-${under}`))).toBeGreaterThanOrEqual(3);
    });

    it.each([
      ...DYE_NAMES.flatMap((dye) => {
        const bg = read(`color-dye-${dye}`);
        const { top, mid, bottom } = headerWash(dye);
        return [
          [`${dye} middle`, overlay(bg, read(`color-dye-${dye}-tint`), mid / 100)],
          [`${dye} top`, overlay(bg, "#000000", top / 100)],
          [`${dye} bottom`, overlay(bg, "#000000", bottom / 100)],
        ];
      }),
      ...["night", "sky-top", "sky-mid", "sky-low"].map((sky) => [sky, read(`color-${sky}`)]),
    ])("white ring on the %s header: 3:1", (_name, ground) => {
      expect(contrastRatio(read("color-white"), ground)).toBeGreaterThanOrEqual(3);
    });

    it("the opened wish's Close: berry against its surface-coloured frame, 3:1", () => {
      expect(contrastRatio(read("color-berry"), read("color-surface"))).toBeGreaterThanOrEqual(3);
    });
  });
});
