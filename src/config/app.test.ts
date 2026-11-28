import { describe, expect, it } from "vitest";
import { APP_NAME } from "./app";

describe("app config", () => {
  it("APP_NAME is the product name, Under Wraps (#65)", () => {
    expect(APP_NAME).toBe("Under Wraps");
  });
});
