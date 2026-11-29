import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Claim redaction holds only while every response is rendered for the person asking (#9, #75).
// Nothing in the app caches rendered output or read data across requests: each page reads the
// session and the database on every request, and React's cache() only dedupes reads inside one
// render. These checks keep it that way. A server cache (`use cache`, unstable_cache, a cached
// fetch) could hand one viewer's wishes or claims to another, or show an owner a claim; a longer
// client cache for dynamic data, or a full prefetch of a list, could show a giver a gift as still
// open after someone else claimed it. Adding any of them needs a per-viewer key, invalidation on
// every claim and wish write, and a test that proves both: make that case in review, then
// update this file.

const ROOT = join(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Each line of app code matching `pattern`, as `file:line: text`. */
function matches(pattern: RegExp): string[] {
  return sourceFiles(SRC).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, i) =>
        pattern.test(line) ? [`${relative(ROOT, file)}:${i + 1}: ${line.trim()}`] : [],
      ),
  );
}

describe("no cache shares one viewer's data with another", () => {
  it("has no server cache of rendered output or reads", () => {
    expect(matches(/["']use cache\b/)).toEqual([]);
    expect(matches(/\b(unstable_cache|cacheLife|cacheTag)\b/)).toEqual([]);
    expect(matches(/force-cache|\bnext:\s*\{\s*revalidate/)).toEqual([]);
  });

  it("prefetches only the shared shell of a route, never its per-viewer data", () => {
    // partialPrefetching (next.config.ts) prefetches each route's static shell. A full prefetch
    // would carry a list's claims as they were when the link scrolled into view.
    expect(matches(/prefetch=\{true\}|prefetch="(full|auto)"|\.prefetch\(/)).toEqual([]);
    expect(matches(/export const prefetch\b/)).toEqual([]);
  });

  it("keeps the client from reusing dynamic data across navigations", () => {
    const config = readFileSync(join(ROOT, "next.config.ts"), "utf8");
    // staleTimes.dynamic stays at its default, 0: every navigation asks the server again.
    expect(config).not.toMatch(/staleTimes/);
    expect(config).toMatch(/partialPrefetching:\s*true/);
  });
});
