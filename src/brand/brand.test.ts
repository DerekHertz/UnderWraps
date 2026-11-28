import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { icoSizes, pngSize, rasterFiles, vectorFiles } from "./files";
import { BRAND } from "./mark";

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel));

describe("the brand files (#65)", () => {
  it.each(vectorFiles().map((f) => [f.path, f.svg]))(
    "%s is what src/brand/mark.ts draws (run `pnpm brand:assets` after changing the mark)",
    (path, svg) => {
      expect(read(path).toString("utf8").trim()).toBe(svg);
    },
  );

  it.each(rasterFiles().map((f) => [f.path, f.sizes]))("%s is a PNG at %j", (path, sizes) => {
    const data = new Uint8Array(read(path));
    if (path.endsWith(".ico")) {
      expect(icoSizes(data)).toEqual(sizes);
      return;
    }
    expect(Buffer.from(data.subarray(1, 4)).toString()).toBe("PNG");
    expect(pngSize(data)).toEqual({ width: sizes[0], height: sizes[0] });
  });

  it("uses the colours of the design tokens in src/ui/theme.css", () => {
    const theme = read("src/ui/theme.css").toString("utf8");
    const token = (name: string) =>
      new RegExp(`--color-${name}:\s*([^;]+);`).exec(theme)?.[1].trim().toLowerCase();
    expect({
      cobalt: token("cobalt"),
      cobaltDeep: token("cobalt-deep"),
      butter: token("butter"),
      tomato: token("tomato"),
      card: token("card"),
      bg: token("bg"),
      ink: token("ink"),
      white: token("white"),
    }).toEqual({
      cobalt: BRAND.cobalt,
      cobaltDeep: BRAND.cobaltDeep,
      butter: BRAND.butter,
      tomato: BRAND.tomato,
      card: BRAND.card,
      bg: BRAND.bg,
      ink: BRAND.ink,
      white: BRAND.white,
    });
    // --color-shade is rgb(40 28 16).
    expect(theme).toMatch(/--color-shade:\s*rgb\(40 28 16\)/);
    expect(BRAND.shade).toBe("#281c10");
  });
});
