// Writes the Under Wraps brand files from src/brand/mark.ts: the SVG sources in src/brand/, the
// favicon (src/app/favicon.ico and icon.svg), the iOS icon (src/app/apple-icon.png) and the
// manifest icons in public/. PNGs are drawn by Playwright's Chromium, already a dev dependency.
//
//   pnpm brand:assets
//
// Run it after changing the mark, and commit what it writes. src/brand/brand.test.ts fails while
// the committed SVGs and the code disagree.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { packIco, rasterFiles, vectorFiles, withSize } from "../src/brand/files";
import { iconSvg } from "../src/brand/svg";

// Run from the repo root (pnpm does).
const root = process.cwd();

function write(rel: string, data: string | Uint8Array) {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
  console.log(`wrote ${rel}`);
}

async function main() {
  for (const f of vectorFiles()) write(f.path, `${f.svg}\n`);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const render = async (svg: string, size: number) => {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(
        `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${withSize(svg, size)}`,
      );
      return new Uint8Array(await page.screenshot({ omitBackground: true, type: "png" }));
    };
    for (const f of rasterFiles()) {
      const svg = iconSvg(f.spec);
      const pngs = [];
      for (const size of f.sizes) pngs.push({ size, data: await render(svg, size) });
      write(f.path, f.path.endsWith(".ico") ? packIco(pngs) : pngs[0].data);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
