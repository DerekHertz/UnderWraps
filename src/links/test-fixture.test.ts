import { describe, expect, it } from "vitest";
import { isTestAuthEnabled } from "@/auth/test-mode";
import { FIXTURE_HOST, previewOptions } from "./test-fixture";

describe("previewOptions", () => {
  it("adds nothing outside test mode, so production runs every guard as built", () => {
    expect(previewOptions(false)).toEqual({});
    // Test mode can't be on in a production build or server, whatever AUTH_TEST_MODE says.
    expect(isTestAuthEnabled({ AUTH_TEST_MODE: "1", GIFT_PRODUCTION_BUILD: "1" })).toBe(false);
    expect(isTestAuthEnabled({ AUTH_TEST_MODE: "1", NODE_ENV: "production" })).toBe(false);
  });

  it("in test mode, lets only the fixture name reach 127.0.0.1", async () => {
    const { resolve, allowAddress } = previewOptions(true);
    expect(await resolve!(FIXTURE_HOST)).toEqual(["127.0.0.1"]);
    expect(allowAddress!("127.0.0.1", FIXTURE_HOST)).toBe(true);
    // The literal, other private addresses, and other names stay refused.
    expect(allowAddress!("127.0.0.1", "127.0.0.1")).toBe(false);
    expect(allowAddress!("127.0.0.1", "evil.test")).toBe(false);
    expect(allowAddress!("10.0.0.1", FIXTURE_HOST)).toBe(false);
    expect(allowAddress!("169.254.169.254", FIXTURE_HOST)).toBe(false);
    expect(allowAddress!("8.8.8.8", "dns.example.test")).toBe(true);
  });

  it("in test mode, treats a name under the fixture name as the fixture, and nothing else", async () => {
    const { resolve, allowAddress } = previewOptions(true);
    const long = `${"a".repeat(63)}.${FIXTURE_HOST}`;
    expect(await resolve!(long)).toEqual(["127.0.0.1"]);
    expect(allowAddress!("127.0.0.1", long)).toBe(true);
    expect(allowAddress!("10.0.0.1", long)).toBe(false);
    // Lookalikes stay refused.
    expect(allowAddress!("127.0.0.1", `x${FIXTURE_HOST}`)).toBe(false);
    expect(allowAddress!("127.0.0.1", `${FIXTURE_HOST}.evil.example`)).toBe(false);
  });
});
