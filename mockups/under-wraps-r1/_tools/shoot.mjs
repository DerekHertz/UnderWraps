// Screenshots every mockup screen at phone and desktop size.
// Usage: node mockups/under-wraps-r1/_tools/shoot.mjs [slug ...]
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const slugs = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["claim-check", "stationers", "boutique"];
const screens = ["index", "home", "giver", "owner", "add", "landing"];
const darkScreens = new Set(["home", "giver", "owner"]);
const sizes = {
  phone: { width: 390, height: 844, deviceScaleFactor: 2 },
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 },
};

const browser = await chromium.launch();
for (const slug of slugs) {
  const out = join(root, slug, "shots");
  mkdirSync(out, { recursive: true });
  for (const screen of screens) {
    const file = join(root, slug, `${screen}.html`);
    if (!existsSync(file)) continue;
    for (const scheme of ["light", "dark"]) {
      if (scheme === "dark" && !darkScreens.has(screen)) continue;
      for (const [size, vp] of Object.entries(sizes)) {
        if (screen === "index" && size === "phone") continue;
        const ctx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: vp.deviceScaleFactor,
          colorScheme: scheme,
          reducedMotion: "reduce",
        });
        const page = await ctx.newPage();
        await page.goto(pathToFileURL(file).href, { waitUntil: "networkidle" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(150);
        const name = `${screen}-${size}${scheme === "dark" ? "-dark" : ""}.png`;
        // First screen as the device shows it, fixed bars in place (used by compare.png).
        if (size === "phone") {
          await page.screenshot({ path: join(out, name.replace(".png", "-fold.png")) });
        }
        // Full-length capture: Playwright pins fixed bars at the first screen's height, so
        // anchor them to the document instead (top bars stay on top, bottom bars at the end).
        await page.evaluate(() => {
          document.documentElement.style.position = "relative";
          document.documentElement.style.minHeight = "100%";
          for (const el of document.querySelectorAll("body *")) {
            if (getComputedStyle(el).position === "fixed") el.style.position = "absolute";
          }
        });
        await page.screenshot({ path: join(out, name), fullPage: true });
        await ctx.close();
        console.log(`${slug}/shots/${name}`);
      }
    }
  }
}
await browser.close();
