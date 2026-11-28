// Screenshots mockup pages at phone (390x844) and desktop (1440x900), light and dark.
// Usage: node mockups/under-wraps-r2/_tools/shoot.mjs <outDir> <page[#hash]> ... [--dark] [--full]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [outDir, ...pages] = args.filter((a) => !a.startsWith("--"));
const sizes = {
  phone: { width: 390, height: 844, scale: 2 },
  desktop: { width: 1440, height: 900, scale: 1 },
};
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
for (const spec of pages) {
  const [name, hash] = spec.split("#");
  for (const scheme of flags.has("--dark") ? ["light", "dark"] : ["light"])
    for (const [size, vp] of Object.entries(sizes)) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.scale,
        colorScheme: scheme,
        reducedMotion: "reduce",
      });
      const page = await ctx.newPage();
      await page.goto(pathToFileURL(join(root, `${name}.html`)).href + (hash ? `#${hash}` : ""), {
        waitUntil: "networkidle",
      });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(600);
      const out = join(
        outDir,
        `${name}${hash ? `-${hash}` : ""}-${size}${scheme === "dark" ? "-dark" : ""}.png`,
      );
      await page.screenshot({ path: out, fullPage: flags.has("--full") });
      console.log(out);
      await ctx.close();
    }
}
await browser.close();
