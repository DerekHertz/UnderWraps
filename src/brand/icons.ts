export const ICON_SOURCE = "src/brand/icon.svg";

export type IconShape = "rounded" | "square";

export type IconFile = { path: string; sizes: number[]; shape: IconShape };

export const SVG_FAVICON = "src/app/icon.svg";

export const RASTER_ICONS: IconFile[] = [
  { path: "src/app/favicon.ico", sizes: [16, 32, 48], shape: "rounded" },
  // iOS rounds the corners itself.
  { path: "src/app/apple-icon.png", sizes: [180], shape: "square" },
  { path: "public/icon-192.png", sizes: [192], shape: "rounded" },
  { path: "public/icon-512.png", sizes: [512], shape: "rounded" },
  // Android adaptive icons: the launcher crops it to its own shape.
  { path: "public/icon-maskable-512.png", sizes: [512], shape: "square" },
];

export function packIco(pngs: { size: number; data: Uint8Array }[]): Uint8Array {
  const header = 6 + 16 * pngs.length;
  const out = new Uint8Array(header + pngs.reduce((n, p) => n + p.data.length, 0));
  const view = new DataView(out.buffer);
  view.setUint16(2, 1, true);
  view.setUint16(4, pngs.length, true);
  let offset = header;
  pngs.forEach((p, i) => {
    const entry = 6 + 16 * i;
    view.setUint8(entry, p.size >= 256 ? 0 : p.size);
    view.setUint8(entry + 1, p.size >= 256 ? 0 : p.size);
    view.setUint16(entry + 4, 1, true);
    view.setUint16(entry + 6, 32, true);
    view.setUint32(entry + 8, p.data.length, true);
    view.setUint32(entry + 12, offset, true);
    out.set(p.data, offset);
    offset += p.data.length;
  });
  return out;
}

export function icoSizes(ico: Uint8Array): number[] {
  const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  return Array.from(
    { length: view.getUint16(4, true) },
    (_, i) => view.getUint8(6 + 16 * i) || 256,
  );
}

export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}
