import { describe, expect, it } from "vitest";
import { isDevUiEnabled } from "./gate";

describe("/dev gate", () => {
  it("is open in development and test", () => {
    expect(isDevUiEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(isDevUiEnabled({ NODE_ENV: "test" })).toBe(true);
  });

  it("404s in production", () => {
    expect(isDevUiEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(isDevUiEnabled({ NODE_ENV: "production", GIFT_DEV_UI: "true" })).toBe(false);
  });

  it("opens in a production build only with GIFT_DEV_UI=1", () => {
    expect(isDevUiEnabled({ NODE_ENV: "production", GIFT_DEV_UI: "1" })).toBe(true);
  });
});
