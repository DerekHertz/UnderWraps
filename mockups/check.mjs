// Accessibility smoke check for every mockup page: axe-core (color-contrast + serious/critical rules),
// with festive touches on and off, plus a reduced-motion check that the unwrap is skipped.
// Usage: node mockups/check.mjs   (PLAYWRIGHT_DIR and AXE_PATH as in shoot.mjs if not resolvable)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.PLAYWRIGHT_DIR ? join(process.env.PLAYWRIGHT_DIR, "..", "x.js") : import.meta.url);
const { chromium } = require("playwright");
const axeSource = readFileSync(process.env.AXE_PATH || require.resolve("axe-core/axe.min.js"), "utf8");
const dirs = (process.env.DIRS || "present-pile,confetti-night,furoshiki,final-a-furoshiki").split(",");
const files = ["index.html", "list-dee.html", "my-list.html", "edit-item.html", "join.html"];

const browser = await chromium.launch();
let failures = 0;
for (const dir of dirs) {
  for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const ctx = await browser.newContext({ viewport: vp });
    for (const file of files) {
      for (const season of ["", "?season=off"]) {
        const p = await ctx.newPage();
        await p.goto(pathToFileURL(join(root, dir, file)).href + season, { waitUntil: "networkidle" });
        await p.evaluate(() => document.fonts.ready);
        await p.addScriptTag({ content: axeSource });
        const res = await p.evaluate(async () => {
          const r = await axe.run(document, { resultTypes: ["violations"] });
          return r.violations.filter((v) => v.id === "color-contrast" || ["serious", "critical"].includes(v.impact)).map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 4).map((n) => `${n.target.join(" ")} :: ${(n.any[0]?.message || "").slice(0, 120)}`) }));
        });
        const hScroll = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        if (res.length || hScroll) {
          failures++;
          console.log(`✗ ${dir}/${file}${season} @${vp.width}`, hScroll ? "HORIZONTAL SCROLL" : "", JSON.stringify(res, null, 1));
        }
        await p.close();
      }
    }
    await ctx.close();
  }
  // Reduced motion: clicking a tile opens the sheet with no unwrap animation running.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(join(root, dir, "list-dee.html")).href, { waitUntil: "networkidle" });
  await p.click('[data-title^="Sourdough"]');
  await p.waitForTimeout(60);
  const rm = await p.evaluate(() => ({
    open: document.getElementById("gift-detail").open,
    running: document.getAnimations().filter((a) => a.effect?.target?.closest?.("[data-gift]")).length,
  }));
  console.log(`${rm.open && rm.running === 0 ? "✓" : "✗"} ${dir} reduced motion: sheet open after 60ms=${rm.open}, tile animations=${rm.running}`);
  if (!(rm.open && rm.running === 0)) failures++;
  await ctx.close();
}
await browser.close();
console.log(failures ? `${failures} problem(s)` : "all clear");
process.exitCode = failures ? 1 : 0;
