import { BRAND } from "./mark";
import { ICONS, iconSvg, logoSvg, wordmarkSvg, type IconSpec } from "./svg";

/** A vector file written as is, relative to the repo root. */
export type VectorFile = { path: string; svg: string };

/** A raster file: one PNG at each size (an .ico packs several). */
export type RasterFile = { path: string; spec: IconSpec; sizes: number[] };

const withSize = (svg: string, size: number) =>
  svg.replace("<svg ", `<svg width="${size}" height="${size}" `);

/** The brand's SVG sources and the favicon SVG. src/brand/brand.test.ts keeps them in step with the code. */
export function vectorFiles(): VectorFile[] {
  return [
    {
      path: "src/brand/mark.svg",
      svg: withSize(iconSvg({ ...ICONS.any, background: "none", scale: 1 }), 64),
    },
    {
      path: "src/brand/mark-small.svg",
      svg: withSize(iconSvg({ ...ICONS.favicon, background: "none", scale: 1 }), 32),
    },
    { path: "src/brand/wordmark.svg", svg: wordmarkSvg() },
    { path: "src/brand/wordmark-light.svg", svg: wordmarkSvg(BRAND.card) },
    { path: "src/brand/logo.svg", svg: logoSvg() },
    { path: "src/app/icon.svg", svg: iconSvg(ICONS.favicon) },
  ];
}

/** Every PNG icon. Next.js links favicon.ico, icon.svg and apple-icon.png itself; the manifest names the rest. */
export function rasterFiles(): RasterFile[] {
  return [
    { path: "src/app/favicon.ico", spec: ICONS.favicon, sizes: [16, 32, 48] },
    { path: "src/app/apple-icon.png", spec: ICONS.apple, sizes: [180] },
    { path: "public/icon-192.png", spec: ICONS.any, sizes: [192] },
    { path: "public/icon-512.png", spec: ICONS.any, sizes: [512] },
    { path: "public/icon-maskable-512.png", spec: ICONS.maskable, sizes: [512] },
  ];
}

/** An .ico holding PNG images (Vista and later read these; every current browser does). */
export function packIco(pngs: { size: number; data: Uint8Array }[]): Uint8Array {
  const header = 6 + 16 * pngs.length;
  const total = header + pngs.reduce((n, p) => n + p.data.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, pngs.length, true);
  let offset = header;
  pngs.forEach((p, i) => {
    const e = 6 + 16 * i;
    view.setUint8(e, p.size >= 256 ? 0 : p.size);
    view.setUint8(e + 1, p.size >= 256 ? 0 : p.size);
    view.setUint8(e + 2, 0); // no palette
    view.setUint8(e + 3, 0);
    view.setUint16(e + 4, 1, true); // planes
    view.setUint16(e + 6, 32, true); // bits per pixel
    view.setUint32(e + 8, p.data.length, true);
    view.setUint32(e + 12, offset, true);
    out.set(p.data, offset);
    offset += p.data.length;
  });
  return out;
}

/** Sizes of the images in an .ico, from its directory. */
export function icoSizes(ico: Uint8Array): number[] {
  const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  const count = view.getUint16(4, true);
  return Array.from({ length: count }, (_, i) => view.getUint8(6 + 16 * i) || 256);
}

/** Width and height from a PNG's IHDR. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export { withSize };
