import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSpans, serverTimingHeader, timed, timingEnabled, type Span } from "./timing";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("timingEnabled", () => {
  it("is off unless asked for", () => {
    expect(timingEnabled({})).toBe(false);
    expect(timingEnabled({ GIFT_SERVER_TIMING: "true" })).toBe(false);
    expect(timingEnabled({ GIFT_SERVER_TIMING: "1" })).toBe(true);
    expect(timingEnabled({ GIFT_SERVER_TIMING: "1", VERCEL_ENV: "preview" })).toBe(true);
  });

  it("is never on in a production deploy, even when asked for", () => {
    expect(timingEnabled({ GIFT_SERVER_TIMING: "1", VERCEL_ENV: "production" })).toBe(false);
  });
});

describe("timed", () => {
  it("records nothing when timing is off", async () => {
    vi.stubEnv("GIFT_SERVER_TIMING", "");
    const spans: Span[] = [];
    await expect(collectSpans(spans, () => timed("auth", async () => 42))).resolves.toBe(42);
    expect(spans).toEqual([]);
  });

  it("records each step, even one that throws, and sends them as a Server-Timing header", async () => {
    vi.stubEnv("GIFT_SERVER_TIMING", "1");
    vi.stubEnv("VERCEL_ENV", "");
    const spans: Span[] = [];
    await collectSpans(spans, async () => {
      await timed("auth", async () => "user");
      await expect(
        timed("membership", async () => {
          throw new Error("gone");
        }),
      ).rejects.toThrow("gone");
    });
    expect(spans.map((s) => s.name)).toEqual(["auth", "membership"]);
    expect(serverTimingHeader(spans)).toMatch(/^auth;dur=\d+\.\d, membership;dur=\d+\.\d$/);
  });
});
