// Regenerates every screenshot. Needs Playwright with Chromium installed.
// Usage: node mockups/shoot.mjs            (all directions)
//        DIRS=furoshiki node mockups/shoot.mjs
// If playwright isn't resolvable from here, point PLAYWRIGHT_DIR at a node_modules/playwright folder.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(process.env.PLAYWRIGHT_DIR ? join(process.env.PLAYWRIGHT_DIR, "..", "x.js") : import.meta.url);
const { chromium } = require("playwright");
const dirs = (process.env.DIRS || "present-pile,confetti-night,furoshiki,final-a-furoshiki").split(",");
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const LAPTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const GIFT = '[data-title^="Sourdough"]';

const shots = [
  ["home", "index.html"],
  ["viewer", "list-dee.html"],
  ["owner", "my-list.html"],
  ["edit", "edit-item.html"],
  ["join", "join.html"],
  ["detail", "list-dee.html", async (p) => { await p.click(GIFT); await p.waitForTimeout(1100); }],
];

const browser = await chromium.launch();
const settle = async (p) => { await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(250); };
for (const dir of dirs) {
  const out = join(root, dir, "screenshots");
  mkdirSync(out, { recursive: true });
  const url = (f) => pathToFileURL(join(root, dir, f)).href;
  for (const [device, ctxOpts] of [["phone", PHONE], ["laptop", LAPTOP]]) {
    const ctx = await browser.newContext(ctxOpts);
    for (const [name, file, act] of shots) {
      if (only && !only.includes(name)) continue;
      const p = await ctx.newPage();
      await p.goto(url(file), { waitUntil: "networkidle" });
      await settle(p);
      if (act) await act(p);
      await p.screenshot({ path: join(out, `${name}-${device}.png`) });
      await p.close();
    }
    if (device === "phone" && (!only || only.includes("plain"))) {
      const p = await ctx.newPage();
      await p.goto(url("index.html") + "?season=off", { waitUntil: "networkidle" });
      await settle(p);
      await p.screenshot({ path: join(out, "home-phone-plain.png") });
      await p.close();
    }
    await ctx.close();
  }
  if (!only || only.includes("strip")) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await p.goto(url("unwrap-strip.html"), { waitUntil: "networkidle" });
    await settle(p);
    await p.screenshot({ path: join(out, "unwrap-strip.png") });
    await ctx.close();
  }
  console.log(`shot ${dir}`);
}
await browser.close();
