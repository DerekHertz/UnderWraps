// Regenerates docs/screenshots/*.png: the app running on the demo seed, at 390px and 1440px.
// Needs a dev server you started yourself, on a seeded database, with the test sign-in on:
//
//   PGLITE_DATA_DIR=<dir> pnpm db:seed
//   PGLITE_DATA_DIR=<dir> AUTH_TEST_MODE=1 AUTH_SECRET=<anything> pnpm exec next dev --port 3300
//   DEMO_URL=http://localhost:3300 node scripts/demo-screenshots.mjs
//
// It signs in as the demo's own people (all @example.com; the test form accepts them in dev only),
// so it never touches Google and refuses any URL that is not localhost.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const base = new URL(process.env.DEMO_URL ?? "http://localhost:3300");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  console.error(`demo-screenshots: only localhost is allowed, got ${base.hostname}.`);
  process.exit(2);
}
const outDir = path.resolve(import.meta.dirname, "..", "docs", "screenshots");
mkdirSync(outDir, { recursive: true });

const viewports = [
  { name: "390", width: 390, height: 844, isMobile: true, hasTouch: true, scale: 2 },
  { name: "1440", width: 1440, height: 900, isMobile: false, hasTouch: false, scale: 1 },
];

async function signIn(page, name) {
  const email = `${name.toLowerCase()}.marigold@example.com`;
  await page.goto("/sign-in");
  const form = page.getByRole("form", { name: "Test sign-in" });
  await form.getByLabel("Test email").fill(email);
  await form.getByLabel("Test name").fill(`${name} Marigold`);
  await form.getByRole("button", { name: "Sign in as test user" }).click();
  await page.getByRole("heading", { level: 1, name: "The Marigold family" }).waitFor();
}

async function openList(page, name) {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Family members" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
}

async function shot(page, vp, file) {
  // The Next dev badge is not part of the app.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important }" });
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  if (overflow > 0) throw new Error(`${file} at ${vp.name}px scrolls sideways by ${overflow}px`);
  // No hover state on the laptop shots.
  if (!vp.hasTouch) await page.mouse.move(0, 0);
  // A fullPage capture draws the fixed tab bar partway down the page, so grow the viewport to the
  // page instead (twice: the taller viewport can change the layout), then put it back.
  for (let i = 0; i < 2; i++) {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, height) });
  }
  await page.screenshot({
    path: path.join(outDir, `${file}-${vp.name}.png`),
    animations: "disabled",
  });
  await page.setViewportSize({ width: vp.width, height: vp.height });
  console.log(`wrote docs/screenshots/${file}-${vp.name}.png`);
}

const browser = await chromium.launch();
try {
  for (const vp of viewports) {
    const context = await browser.newContext({
      baseURL: base.origin,
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      deviceScaleFactor: vp.scale,
    });
    const page = await context.newPage();
    // Opal: the family home, and her own list. She never sees who is getting her wishes.
    await signIn(page, "Opal");
    await shot(page, vp, "family-home");
    await page.goto("/my-list");
    await page.getByRole("heading", { level: 1, name: "My list" }).waitFor();
    await shot(page, vp, "my-list-owner");
    // Basil's list as Opal sees it: Opal is one of the people claiming from it.
    await openList(page, "Basil Marigold");
    await shot(page, vp, "member-list");
    await context.close();
  }
} finally {
  await browser.close();
}
