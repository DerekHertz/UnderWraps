import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser, Page, TestInfo } from "@playwright/test";
import { CAP_URL } from "./servers";

// The family-cap server's people (e2e/cap-seed.ts), one pair per device size.

export type CapPeople = { late: string; approved: string };
export type CapSeed = Record<string, CapPeople>;

/** Where e2e/cap-seed.ts leaves the sessions, beside the server's database. */
export function capSeedFile(): string {
  const root = process.env.E2E_DB_ROOT;
  if (!root) throw new Error("E2E_DB_ROOT is set by playwright.config.ts");
  return path.join(root, "cap-sessions.json");
}

export function capPeople(testInfo: TestInfo): CapPeople {
  const seed = JSON.parse(readFileSync(capSeedFile(), "utf8")) as CapSeed;
  const people = seed[testInfo.project.name];
  if (!people) throw new Error(`No cap people seeded for ${testInfo.project.name}`);
  return people;
}

/** A new context at this project's device size on the cap server, signed in, and a page in it. */
export async function capPerson(
  browser: Browser,
  testInfo: TestInfo,
  sessionToken: string,
): Promise<Page> {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: CAP_URL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  await context.addCookies([
    {
      name: "authjs.session-token",
      value: sessionToken,
      url: CAP_URL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  return context.newPage();
}
