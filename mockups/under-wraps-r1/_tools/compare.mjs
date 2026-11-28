// Builds compare.png: home + giver list at phone size (first screen) for all three directions.
// Usage: node mockups/under-wraps-r1/_tools/compare.mjs   (run shoot.mjs first)
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const directions = [
  ["claim-check", "Claim Check", "Archivo · graphite + ruby · claim tickets"],
  ["stationers", "Stationers", "Bodoni Moda + Hanken Grotesk · Nile blue + navy · sealed tint"],
  ["boutique", "Evergreen", "Gloock + Schibsted Grotesk · evergreen + brass · ribbon and seal"],
];
const img = (slug, shot) =>
  `data:image/png;base64,${readFileSync(join(root, slug, "shots", `${shot}-phone-fold.png`)).toString("base64")}`;

const cols = directions
  .map(
    ([slug, name, note]) => `
  <section>
    <h2>${name}</h2><p>${note}</p>
    <div class="pair">
      <figure><img src="${img(slug, "home")}" alt=""><figcaption>Family home</figcaption></figure>
      <figure><img src="${img(slug, "giver")}" alt=""><figcaption>Ruth's list, as a giver</figcaption></figure>
    </div>
  </section>`,
  )
  .join("");

const html = `<!doctype html><meta charset="utf-8">
<style>
  body { margin: 0; padding: 48px; background: #e9e9e7; font: 16px/1.4 system-ui, sans-serif; color: #18181b; }
  h1 { margin: 0 0 32px; font-size: 28px; }
  main { display: flex; gap: 56px; }
  h2 { margin: 0; font-size: 22px; }
  section > p { margin: 4px 0 16px; color: #52525b; }
  .pair { display: flex; gap: 20px; }
  figure { margin: 0; }
  img { display: block; width: 390px; height: 844px; object-fit: cover; object-position: top;
        border-radius: 28px; box-shadow: 0 12px 32px -12px rgba(0,0,0,.35); }
  figcaption { margin-top: 10px; font-size: 14px; color: #52525b; }
</style>
<h1>Under Wraps · redesign directions r1 · phone, 390×844</h1>
<main>${cols}</main>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2700, height: 1100 } });
await page.setContent(html, { waitUntil: "load" });
await page.screenshot({ path: join(root, "compare.png"), fullPage: true });
await browser.close();
console.log("compare.png written");
