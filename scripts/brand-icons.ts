// Writes every app icon from src/brand/icon.svg (see src/brand/icons.ts): the favicon (.ico and
// .svg), the iOS icon and the manifest PNGs. Chromium from Playwright, already a dev dependency,
// draws the PNGs.
//
//   pnpm brand:icons
//
// Run it after replacing the source and commit what it writes. src/brand/brand.test.ts fails while
// src/app/icon.svg and the source disagree.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { ICON_SOURCE, packIco, RASTER_ICONS, SVG_FAVICON } from "../src/brand/icons";

// Run from the repo root (pnpm does).
const root = process.cwd();
const at = (rel: string) => path.join(root, rel);

async function main() {
  copyFileSync(at(ICON_SOURCE), at(SVG_FAVICON));
  console.log(`wrote ${SVG_FAVICON}`);

  const source = `data:image/svg+xml;base64,${readFileSync(at(ICON_SOURCE)).toString("base64")}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const icon of RASTER_ICONS) {
      const pngs = [];
      for (const size of icon.sizes) {
        await page.setViewportSize({ width: size, height: size });
        const radius = icon.shape === "rounded" ? "22%" : "0";
        await page.setContent(
          `<!doctype html><style>html,body{margin:0;background:transparent}img{display:block;width:${size}px;height:${size}px;border-radius:${radius}}</style><img src="${source}">`,
        );
        await page.locator("img").evaluate((img: HTMLImageElement) => img.decode());
        const data = new Uint8Array(await page.screenshot({ omitBackground: true, type: "png" }));
        pngs.push({ size, data });
      }
      mkdirSync(path.dirname(at(icon.path)), { recursive: true });
      writeFileSync(at(icon.path), icon.path.endsWith(".ico") ? packIco(pngs) : pngs[0].data);
      console.log(`wrote ${icon.path}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
