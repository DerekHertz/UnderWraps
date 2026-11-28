import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ICON_SOURCE, icoSizes, pngSize, RASTER_ICONS, SVG_FAVICON } from "./icons";

const root = join(__dirname, "..", "..");
const read = (rel: string) => readFileSync(join(root, rel));

describe("the app icons (#65)", () => {
  it("come from one square SVG source", () => {
    const svg = read(ICON_SOURCE).toString("utf8");
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 512 512"/);
    // Self-contained: no fonts or files to fetch, so every browser draws the same icon.
    expect(svg).not.toMatch(/<text|<image|href=|@import|url\(http/);
  });

  it(`${SVG_FAVICON} is the source (run \`pnpm brand:icons\` after changing it)`, () => {
    expect(read(SVG_FAVICON).toString("utf8")).toBe(read(ICON_SOURCE).toString("utf8"));
  });

  it.each(RASTER_ICONS.map((i) => [i.path, i.sizes]))("%s is a PNG at %j", (path, sizes) => {
    const data = new Uint8Array(read(path));
    if (path.endsWith(".ico")) {
      expect(icoSizes(data)).toEqual(sizes);
      return;
    }
    expect(Buffer.from(data.subarray(1, 4)).toString()).toBe("PNG");
    expect(pngSize(data)).toEqual({ width: sizes[0], height: sizes[0] });
  });
});
