import { expect, type Locator, type Page } from "@playwright/test";

type Rgba = [number, number, number, number];

function rgba(colour: string): Rgba {
  const parts = colour
    .match(/rgba?\(([^)]+)\)/)?.[1]
    .split(/[\s,/]+/)
    .filter(Boolean);
  if (!parts || parts.length < 3) throw new Error(`not an rgb() colour: ${colour}`);
  const [r, g, b, a = "1"] = parts;
  return [Number(r), Number(g), Number(b), Number(a)];
}

function luminance([r, g, b]: Rgba) {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgba, b: Rgba) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The focused element: who it is, whether it shows a focus ring, and the ring's colour. */
function focused(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const style = getComputedStyle(el);
    return {
      id: el.dataset.ringStop ?? "",
      visible: el.matches(":focus-visible"),
      style: style.outlineStyle,
      width: parseFloat(style.outlineWidth),
      colour: style.outlineColor,
    };
  });
}

/**
 * Keyboard focus on a light panel (a form or a sheet) hosted in a cloth or sky band: Tab forward
 * through `controls` and Shift+Tab back, in light and in dark mode, and every ring is a solid
 * outline that differs from the panel and clears 3:1 against it (WCAG 2.2 SC 1.4.11). The rings sit
 * inside the panel's padding, so the panel is what they are drawn on.
 */
export async function expectRingsOnPanel(page: Page, panel: Locator, controls: Locator[]) {
  for (const [i, control] of controls.entries()) {
    await control.evaluate((el, n) => (el.dataset.ringStop = String(n)), i);
  }
  const order = controls.map((_, i) => String(i));
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const surface = rgba(await panel.evaluate((el) => getComputedStyle(el).backgroundColor));
    expect(surface[3], `the ${scheme} panel is opaque`).toBe(1);

    await controls[0].focus();
    // Forward to the last control, then back to the first: every stop is reached by the keyboard.
    const keys = [...order.slice(1).map(() => "Tab"), ...order.slice(1).map(() => "Shift+Tab")];
    const stops = [...order.slice(1), ...order.slice(0, -1).reverse()];
    for (const [step, key] of keys.entries()) {
      await page.keyboard.press(key);
      const ring = await focused(page);
      const where = `${scheme}: control ${stops[step]} after ${key}`;
      expect(ring?.id, `${where} has focus`).toBe(stops[step]);
      expect(ring?.visible, `${where} matches :focus-visible`).toBe(true);
      expect(ring?.style, `${where} draws a solid ring`).toBe("solid");
      expect(ring?.width, `${where} ring width`).toBeGreaterThanOrEqual(2);
      const colour = rgba(ring!.colour);
      expect(colour.slice(0, 3), `${where}: ring differs from the panel`).not.toEqual(
        surface.slice(0, 3),
      );
      const ratio = contrast(colour, surface);
      expect(
        ratio,
        `${where}: ring ${ring!.colour} on panel rgb(${surface.slice(0, 3).join(", ")}) is ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(3);
    }
  }
  await page.emulateMedia({ colorScheme: null });
}
