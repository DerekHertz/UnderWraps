import { describe, expect, it } from "vitest";
import { isTestAuthEnabled, isTestEmail } from "./test-mode";

describe("isTestEmail", () => {
  it("accepts e2e users and the demo seed's users", () => {
    expect(isTestEmail("ruth@example.test")).toBe(true);
    expect(isTestEmail("opal.marigold@example.com")).toBe(true);
  });

  it("refuses every other domain, including look-alikes", () => {
    for (const email of [
      "someone@gmail.com",
      "someone@example.org",
      "someone@example.com.evil.org",
      "someone@evil.org?@example.com",
      "someone@notexample.com",
      "someone@sub.example.com",
      "@example.com",
      "",
    ]) {
      expect(isTestEmail(email), email).toBe(false);
    }
  });
});

describe("isTestAuthEnabled", () => {
  it("is never on in production", () => {
    expect(isTestAuthEnabled({ AUTH_TEST_MODE: "1", NODE_ENV: "production" })).toBe(false);
    expect(isTestAuthEnabled({ AUTH_TEST_MODE: "1", NODE_ENV: "development" })).toBe(true);
    expect(isTestAuthEnabled({ NODE_ENV: "development" })).toBe(false);
  });
});
