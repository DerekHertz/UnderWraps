// Generates the static mockup HTML from each direction's pages.mjs.
// Usage: node mockups/build.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
export const directions = (process.env.DIRS || "present-pile,confetti-night,furoshiki,final-a-furoshiki").split(",");

for (const dir of directions) {
  const { pages } = await import(pathToFileURL(join(root, dir, "pages.mjs")).href);
  for (const [file, render] of Object.entries(pages)) {
    writeFileSync(join(root, dir, file), render());
  }
  console.log(`built ${dir}: ${Object.keys(pages).join(", ")}`);
}
