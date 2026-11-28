/**
 * Every app icon, drawn from one file: src/brand/icon.svg (a full-bleed 512 square whose content
 * sits inside the central 80% circle). `scripts/brand-icons.ts` writes these from it; swap the
 * source and rerun `pnpm brand:icons` to change every icon at once.
 *
 * Next.js links favicon.ico, icon.svg and apple-icon.png from src/app itself; the manifest
 * (src/app/manifest.ts) names the PNGs in public/.
 */
export const ICON_SOURCE = "src/brand/icon.svg";

/** "rounded": corners cut to a 22% radius (shown as is). "square": full-bleed, for masks. */
export type IconShape = "rounded" | "square";

export type IconFile = { path: string; sizes: number[]; shape: IconShape };

/** The favicon SVG is the source itself, copied as is. */
export const SVG_FAVICON = "src/app/icon.svg";

export const RASTER_ICONS: IconFile[] = [
  // Browser tabs that don't take the SVG.
  { path: "src/app/favicon.ico", sizes: [16, 32, 48], shape: "rounded" },
  // iOS home screen: iOS rounds the corners itself.
  { path: "src/app/apple-icon.png", sizes: [180], shape: "square" },
  // Install prompts and launchers that show the icon as is.
  { path: "public/icon-192.png", sizes: [192], shape: "rounded" },
  { path: "public/icon-512.png", sizes: [512], shape: "rounded" },
  // Android adaptive icons: the launcher crops it to its own shape.
  { path: "public/icon-maskable-512.png", sizes: [512], shape: "square" },
];

/** An .ico holding PNG images (every current browser reads these). */
export function packIco(pngs: { size: number; data: Uint8Array }[]): Uint8Array {
  const header = 6 + 16 * pngs.length;
  const out = new Uint8Array(header + pngs.reduce((n, p) => n + p.data.length, 0));
  const view = new DataView(out.buffer);
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, pngs.length, true);
  let offset = header;
  pngs.forEach((p, i) => {
    const entry = 6 + 16 * i;
    view.setUint8(entry, p.size >= 256 ? 0 : p.size);
    view.setUint8(entry + 1, p.size >= 256 ? 0 : p.size);
    view.setUint16(entry + 4, 1, true); // colour planes
    view.setUint16(entry + 6, 32, true); // bits per pixel
    view.setUint32(entry + 8, p.data.length, true);
    view.setUint32(entry + 12, offset, true);
    out.set(p.data, offset);
    offset += p.data.length;
  });
  return out;
}

/** The image sizes listed in an .ico's directory. */
export function icoSizes(ico: Uint8Array): number[] {
  const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  return Array.from(
    { length: view.getUint16(4, true) },
    (_, i) => view.getUint8(6 + 16 * i) || 256,
  );
}

/** Width and height from a PNG's header. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
