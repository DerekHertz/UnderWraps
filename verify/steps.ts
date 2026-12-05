import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { stepAt, stepsNotRun, type StepId } from "./manifest";

/** This run's own directory, made fresh by the runner (scripts/verify.mjs); screenshots and results land here. */
if (!process.env.VERIFY_RUN_DIR) throw new Error("Run this through `pnpm verify`.");
export const ARTIFACTS = path.resolve(process.env.VERIFY_RUN_DIR);

export type StepResult = {
  n: number;
  id: string;
  title: string;
  viewport: string;
  status: "pass" | "fail" | "skipped";
  ms: number;
  error?: string;
  screenshot?: string;
};

/**
 * The first lines of an assertion message, cut off where Playwright starts dumping the received
 * value (a whole HTML or RSC response), each line capped.
 */
function briefly(message: string) {
  const lines: string[] = [];
  for (const line of message.split("\n").slice(0, 12)) {
    lines.push(line.slice(0, 200));
    if (line.startsWith("Received")) break;
  }
  return lines.join("\n");
}

const toPosix = (p: string) => p.split(path.sep).join("/");

async function screenshot(page: Page, file: string) {
  await page.evaluate(() => document.fonts.ready);
  // Hide the Next.js dev badge (the runner uses `next dev` for the test-only sign-in).
  await page.screenshot({
    path: file,
    animations: "disabled",
    style: "nextjs-portal { display: none !important }",
  });
}

/**
 * Records one result per journey step and viewport, with a screenshot of the page the step ends
 * on. Titles, order and blocking come from verify/manifest.ts; a step called out of that order
 * fails. A failing step keeps going when the later steps don't depend on it (`blocking: false`),
 * otherwise the rest are reported as skipped. `finish()` writes results/<viewport>.json for
 * scripts/verify.mjs and fails the test if any step failed or never ran.
 */
export function recorder(testInfo: TestInfo) {
  const viewport = testInfo.project.name;
  const dir = path.join(ARTIFACTS, viewport);
  mkdirSync(dir, { recursive: true });
  const results: StepResult[] = [];
  let blockedBy: string | null = null;

  async function step(id: StepId, page: Page, run: () => Promise<void>) {
    const n = results.length + 1;
    let spec;
    try {
      spec = stepAt(n, id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ n, id, title: id, viewport, status: "fail", ms: 0, error: message });
      blockedBy ??= `${n} ${id}`;
      return;
    }
    const { title, blocking } = spec;
    const base = { n, id, title, viewport };
    if (blockedBy) {
      results.push({ ...base, status: "skipped", ms: 0, error: `blocked by ${blockedBy}` });
      return;
    }
    const started = Date.now();
    const file = path.join(dir, `${String(n).padStart(2, "0")}-${id}.png`);
    try {
      await run();
      // A real user on a phone scrolls up and down, never sideways.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
      await screenshot(page, file);
      results.push({
        ...base,
        status: "pass",
        ms: Date.now() - started,
        screenshot: toPosix(path.relative(ARTIFACTS, file)),
      });
    } catch (error) {
      const failed = file.replace(/\.png$/, "-FAILED.png");
      let shot: string | undefined;
      try {
        await screenshot(page, failed);
        shot = toPosix(path.relative(ARTIFACTS, failed));
      } catch {
        // The page is gone; the error below says why.
      }
      // Playwright colors its messages; the summary and the JSON want plain text.
      const message = (error instanceof Error ? error.message : String(error)).replace(
        new RegExp(`${String.fromCharCode(27)}\[[0-9;]*m`, "g"),
        "",
      );
      results.push({
        ...base,
        status: "fail",
        ms: Date.now() - started,
        error: briefly(message),
        screenshot: shot,
      });
      if (blocking) blockedBy = `${n} ${id}`;
    }
  }

  function finish() {
    for (const { n, id } of stepsNotRun(results.map((r) => r.id))) {
      const error = "the journey never ran this step";
      results.push({ n, id, title: id, viewport, status: "fail", ms: 0, error });
    }
    mkdirSync(path.join(ARTIFACTS, "results"), { recursive: true });
    writeFileSync(
      path.join(ARTIFACTS, "results", `${viewport}.json`),
      JSON.stringify(results, null, 2),
    );
    const failed = results.filter((r) => r.status === "fail");
    if (failed.length > 0) {
      throw new Error(`${viewport}: failed step(s): ${failed.map((r) => r.id).join(", ")}`);
    }
  }

  return { step, finish };
}
