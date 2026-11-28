import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The verify skill's docs name journey steps by number and id, and count them. These checks keep
// them in step with verify/journey.spec.ts, so a new step can't leave the docs describing an older
// journey (#56).
const root = join(__dirname, "..");
const skill = join(root, ".claude", "skills", "verify-gift-app");
const journey = readFileSync(join(root, "verify", "journey.spec.ts"), "utf8");
const skillMd = readFileSync(join(skill, "SKILL.md"), "utf8");
const features = readdirSync(join(skill, "features")).map((name) => ({
  name: `features/${name}`,
  text: readFileSync(join(skill, "features", name), "utf8"),
}));
const docs = [{ name: "SKILL.md", text: skillMd }, ...features];

/** Each `await step("id", ...)` in the journey, in order, and whether it blocks the rest. */
const steps = journey
  .split(/await step\(/)
  .slice(1)
  .map((call) => ({
    id: /^\s*"([a-z-]+)"/.exec(call)![1],
    blocking: !/\{\s*blocking:\s*false\s*\}/.test(call),
  }));
const ids = steps.map((s) => s.id);
const numberOf = (id: string) => ids.indexOf(id) + 1;

describe("the verify skill's docs match the journey", () => {
  it("the journey has steps to compare", () => {
    expect(ids.length).toBeGreaterThan(20);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("SKILL.md's step table lists every step, numbered in journey order", () => {
    const rows = [...skillMd.matchAll(/^\|\s*(\d+)\s*\|\s*`([a-z-]+)`/gm)].map(
      ([, n, id]) => `${Number(n)} ${id}`,
    );
    expect(rows).toEqual(ids.map((id, i) => `${i + 1} ${id}`));
  });

  it("SKILL.md names exactly the steps that never block", () => {
    const sentence = /except steps ([\d, and]+), which never block/.exec(skillMd);
    expect(sentence, "the non-blocking sentence").not.toBeNull();
    const listed = [...sentence![1].matchAll(/\d+/g)].map(Number);
    const nonBlocking = steps.flatMap((s, i) => (s.blocking ? [] : [i + 1]));
    expect(listed).toEqual(nonBlocking);
  });

  it("every numbered screenshot or FAIL line names its step's number", () => {
    const wrong: string[] = [];
    for (const { name, text } of docs) {
      const mentions = [
        ...text.matchAll(/`(\d{2})-([a-z-]+)(?:\.png)?`/g),
        ...text.matchAll(/FAIL (\d+) ([a-z-]+)/g),
      ];
      for (const [match, n, id] of mentions) {
        if (Number(n) !== numberOf(id)) wrong.push(`${name}: ${match} (step ${numberOf(id)})`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("the pass counts are for both viewports with one step failing on each", () => {
    const total = ids.length * 2;
    const counts = docs.flatMap(({ name, text }) =>
      [...text.matchAll(/`(\d+)\/(\d+)`/g)].map(([match]) => `${name}: ${match}`),
    );
    expect(counts.length).toBeGreaterThan(0);
    expect(counts.filter((count) => !count.endsWith(`\`${total - 2}/${total}\``))).toEqual([]);
  });

  it("the feature map names each step once, and only steps the journey has", () => {
    const readme = features.find((f) => f.name === "features/README.md")!.text;
    const mapped = [...readme.matchAll(/^- \[[^\]]+\]\([^)]+\) \(([^)]+)\)/gm)].flatMap(
      ([, list]) => [...list.matchAll(/`([a-z-]+)`/g)].map(([, id]) => id),
    );
    expect(mapped.filter((id) => !ids.includes(id))).toEqual([]);
    expect(ids.filter((id) => !mapped.includes(id))).toEqual([]);
  });
});
