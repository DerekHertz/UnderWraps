import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { getDb } from "@/db";
import type { PgliteDb } from "@/db/pglite";
import { sessions, users } from "@/db/schema";
import { createFamily } from "@/family/actions";
import { previewLink } from "./actions";
import { LINK_PREVIEW_LIMIT } from "./rate-limit";

// previewLink as a request reaches it: only the session cookie is faked (as in src/items), every
// query goes to a fresh PGlite database, and the page fetch itself is replaced (its guards are
// tested in ./fetch-page.test.ts against a local fixture server).
vi.mock("@/db", async (importOriginal) => {
  const { createTestDb } = await import("@/db/pglite");
  const testDb = createTestDb();
  return { ...(await importOriginal<typeof import("@/db")>()), getDb: () => testDb };
});

let requestCookie = "";
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "localhost:3000", "x-forwarded-proto": "http", cookie: requestCookie }),
  cookies: async () => ({ set: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const previewUrl = vi.fn();
vi.mock("./preview", () => ({ previewUrl: (...args: unknown[]) => previewUrl(...args) }));

vi.stubEnv("AUTH_SECRET", "unit-test-only-not-a-secret");
vi.stubEnv("AUTH_TEST_MODE", "");

const MUG = { title: "Trail mug", priceCents: 2499, imageUrl: "https://cdn.example.test/m.jpg" };
const LINK = "https://shop.example.test/mug";

let db: PgliteDb;
beforeAll(async () => {
  db = (await getDb()) as PgliteDb;
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(() => {
  requestCookie = "";
  previewUrl.mockReset();
  previewUrl.mockResolvedValue(MUG);
});

async function signIn(name: string) {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test` })
    .returning();
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: user.id, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

async function member(name: string) {
  await signIn(name);
  const data = new FormData();
  data.set("name", `${name}'s family`);
  await createFamily({}, data).catch(() => {});
}

describe("previewLink", () => {
  it("previews for a signed-in family member, with every fetch guard on", async () => {
    await member("Ann");
    expect(await previewLink(LINK)).toEqual(MUG);
    // No test-mode exceptions: production options.
    expect(previewUrl).toHaveBeenCalledWith(LINK, {});
  });

  it("is empty, without fetching, when signed out or not in a family", async () => {
    expect(await previewLink(LINK)).toEqual({});
    await signIn("Stranger");
    expect(await previewLink(LINK)).toEqual({});
    expect(previewUrl).not.toHaveBeenCalled();
  });

  it("is empty, without fetching, for input that isn't a link-sized string", async () => {
    await member("Ben");
    for (const bad of [
      undefined,
      42,
      { url: LINK },
      `https://a.example.test/${"x".repeat(2048)}`,
    ]) {
      expect(await previewLink(bad)).toEqual({});
    }
    expect(previewUrl).not.toHaveBeenCalled();
  });

  it(`allows ${LINK_PREVIEW_LIMIT.limit} previews per user per window, then is empty`, async () => {
    await member("Cal");
    // Mid-window, so the count can't roll over during the test. Only Date is faked.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-25T10:05:00Z") });
    onTestFinished(() => void vi.useRealTimers());
    for (let i = 0; i < LINK_PREVIEW_LIMIT.limit; i++) {
      expect(await previewLink(LINK)).toEqual(MUG);
    }
    expect(await previewLink(LINK)).toEqual({});
    expect(previewUrl).toHaveBeenCalledTimes(LINK_PREVIEW_LIMIT.limit);
    // Someone else still can.
    await member("Dee");
    expect(await previewLink(LINK)).toEqual(MUG);
  });

  it("never throws to the client", async () => {
    await member("Eve");
    previewUrl.mockRejectedValue(new Error("boom"));
    expect(await previewLink(LINK)).toEqual({});
  });
});
