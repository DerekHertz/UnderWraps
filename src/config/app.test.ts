import { describe, expect, it } from "vitest";
import { APP_NAME } from "./app";

describe("app config", () => {
  it("APP_NAME is the placeholder name", () => {
    expect(APP_NAME).toBe("gift-app");
  });
});
