import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext, Page, TestInfo } from "@playwright/test";
import { PROD_SESSIONS_URL } from "./servers";

// The production build with signed-in people (#97): what only a production build does, like
// prefetching and the tabs' cache, tested as a person sees it. e2e/prod-seed.ts seeds its families
// before the server starts; each test takes its own, on each device size.

export const PROD_FAMILY = "Lindqvist";

/** One family per test that needs one. */
export const PROD_SLOTS = ["others", "own", "owner", "session", "invite", "flash", "back"] as const;
export type ProdSlot = (typeof PROD_SLOTS)[number];

type Adult = { memberId: string; kidIds: string[]; sessionToken: string };
export type ProdFamily = { ann: Adult; ben: Adult; cal: Adult; wishes: string[] };
export type ProdSeed = Record<string, ProdFamily>;

/** Where e2e/prod-seed.ts leaves the sessions, beside the server's database. */
export function prodSeedFile(): string {
  const root = process.env.E2E_DB_ROOT;
  if (!root) throw new Error("E2E_DB_ROOT is set by playwright.config.ts");
  return path.join(root, "prod-sessions.json");
}

/** This test's family: Ann, who has three wishes, and Ben and Cal, who have none. */
export function prodFamily(testInfo: TestInfo, slot: ProdSlot): ProdFamily {
  const seed = JSON.parse(readFileSync(prodSeedFile(), "utf8")) as ProdSeed;
  const family = seed[`${testInfo.project.name}/${slot}`];
  if (!family) throw new Error(`No family seeded for ${testInfo.project.name}/${slot}`);
  return family;
}

/** Signs `context` in as `adult` on the production server: their session cookie. */
export async function signInOnProd(context: BrowserContext, adult: Adult) {
  await context.addCookies([
    {
      name: "authjs.session-token",
      value: adult.sessionToken,
      url: PROD_SESSIONS_URL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

/** A new context at this project's device size, signed in as `adult`, and a page in it. */
export async function prodPerson(
  browser: Browser,
  testInfo: TestInfo,
  adult: Adult,
): Promise<Page> {
  const { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor } = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: PROD_SESSIONS_URL,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  });
  await signInOnProd(context, adult);
  return context.newPage();
}
