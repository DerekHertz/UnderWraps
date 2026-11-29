import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { PgliteDb } from "@/db/pglite";
import { POST } from "./route";

// The route handler as a request reaches it in test mode, on a fresh PGlite database.
vi.mock("@/db", async (importOriginal) => {
  const { createTestDb } = await import("@/db/pglite");
  const testDb = createTestDb();
  return { ...(await importOriginal<typeof import("@/db")>()), getDb: vi.fn(() => testDb) };
});

const URL_ = "http://localhost:3101/test/seed-family";
let n = 0;

function family() {
  n += 1;
  return { family: "Whitfield", adults: [{ name: "Ann", email: `ann-route-${n}@example.test` }] };
}

function post(headers: Record<string, string>, body = JSON.stringify(family())) {
  return new Request(URL_, { method: "POST", headers, body });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("AUTH_TEST_MODE", "1");
  vi.stubEnv("GIFT_PRODUCTION_BUILD", "");
  vi.mocked(getDb).mockClear();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await ((await getDb()) as PgliteDb).$client.close();
});

describe("POST /test/seed-family", () => {
  it("seeds a JSON family sent without an Origin (e2e/seed.ts) or from its own origin", async () => {
    for (const headers of <Record<string, string>[]>[
      { "content-type": "application/json" },
      { "content-type": "application/json; charset=utf-8", origin: "http://localhost:3101" },
    ]) {
      const response = await POST(post(headers));
      expect(response.status, JSON.stringify(headers)).toBe(200);
      expect((await response.json()).adults).toHaveLength(1);
    }
  });

  it("refuses anything but JSON with a 415, before reading the body", async () => {
    for (const headers of <Record<string, string>[]>[
      {},
      { "content-type": "text/plain" },
      { "content-type": "application/x-www-form-urlencoded" },
      { "content-type": "multipart/form-data; boundary=x" },
    ]) {
      const request = post(headers);
      const response = await POST(request);
      expect(response.status, JSON.stringify(headers)).toBe(415);
      expect(request.bodyUsed).toBe(false);
    }
    expect(getDb).not.toHaveBeenCalled();
  });

  it("refuses a browser Origin other than its own with a 403, before reading the body", async () => {
    for (const origin of [
      "http://localhost:3100",
      "http://127.0.0.1:3101",
      "https://localhost:3101",
      "http://evil.example",
      "null",
    ]) {
      const request = post({ "content-type": "application/json", origin });
      const response = await POST(request);
      expect(response.status, origin).toBe(403);
      expect(request.bodyUsed).toBe(false);
    }
    expect(getDb).not.toHaveBeenCalled();
  });

  it("is a 404 outside test mode, whatever is sent", async () => {
    vi.stubEnv("AUTH_TEST_MODE", "");
    const response = await POST(post({ "content-type": "application/json" }));
    expect(response.status).toBe(404);
    expect(getDb).not.toHaveBeenCalled();
  });
});
