import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";
import { REDUCED_MS, SHEET_MS, UNWRAP_MS } from "./motion";

// Read the real theme file, so the test checks what ships, not a copy of it.
const theme = readFileSync(new URL("./theme.css", import.meta.url), "utf8");

function token(name: string): string {
  const match = theme.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`--${name} is not defined in theme.css`);
  return match[1].trim();
}

/** Every text-on-background pair from #1 "Design tokens (final)" plus the ones the components use. */
const TEXT_PAIRS: Array<[text: string, background: string, use: string]> = [
  ["ink", "card", "body and headings on cards"],
  ["ink", "bg", "body and headings on the page"],
  ["ink-2", "card", "secondary text on cards"],
  ["ink-2", "bg", "secondary text on the page, note box"],
  ["white", "cobalt", "primary button, event banner, avatar"],
  ["white", "cobalt-deep", "primary button hover"],
  ["on-cobalt-2", "cobalt", "event banner date"],
  ["cobalt", "card", "prices, links"],
  ["cobalt", "bg", "wordmark"],
  ["cobalt", "cobalt-pale", "round icon button"],
  ["cobalt-deep", "cobalt-pale", "paste button"],
  ["ink", "cobalt-pale", "invite panel heading"],
  ["ink-2", "cobalt-pale", "invite panel text"],
  ["me-ink", "me-bg", "claimed by you"],
  ["me-ink", "card", "you're getting, link check"],
  ["other-ink", "other-bg", "claimed by someone else"],
  ["new-ink", "new-bg", "2 new badge"],
  ["disabled-ink", "disabled-bg", "disabled button"],
];

describe("design tokens", () => {
  it.each(TEXT_PAIRS)("%s on %s meets AA 4.5:1 (%s)", (text, background) => {
    const ratio = contrastRatio(token(`color-${text}`), token(`color-${background}`));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it("matches the ratios quoted in #1", () => {
    const r = (a: string, b: string) =>
      Math.round(contrastRatio(token(`color-${a}`), token(`color-${b}`)) * 10) / 10;
    expect(r("ink", "card")).toBe(14.9);
    expect(r("ink-2", "card")).toBe(7.6);
    expect(r("white", "cobalt")).toBe(7.5);
    expect(r("cobalt", "card")).toBe(7.4);
  });

  it("JavaScript motion constants match the CSS duration tokens", () => {
    expect(token("duration-unwrap")).toBe(`${UNWRAP_MS}ms`);
    expect(token("duration-sheet")).toBe(`${SHEET_MS}ms`);
    expect(token("duration-reduced")).toBe(`${REDUCED_MS}ms`);
    expect(UNWRAP_MS).toBe(600);
    expect(REDUCED_MS).toBeLessThanOrEqual(150);
  });
});
