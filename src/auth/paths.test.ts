import { describe, expect, it } from "vitest";
import { isPublicPath, safeCallbackPath, signInRedirectPath } from "./paths";

describe("sign-in guard paths", () => {
  it("lets signed-out visitors open sign-in, invite links, the dev gallery and Auth.js", () => {
    for (const path of ["/sign-in", "/join/abc123", "/dev", "/dev/ui/list", "/api/auth/signin"]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("guards everything else, including look-alike paths", () => {
    for (const path of ["/", "/families/1", "/sign-in-x", "/join", "/joined/x", "/developer"]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it("sends a signed-out visit back where it started after sign-in", () => {
    expect(signInRedirectPath("/", "")).toBe("/sign-in");
    expect(signInRedirectPath("/families/1", "?tab=me")).toBe(
      "/sign-in?callbackUrl=%2Ffamilies%2F1%3Ftab%3Dme",
    );
  });

  it("only returns to same-site paths after sign-in", () => {
    expect(safeCallbackPath("/families/1?tab=me")).toBe("/families/1?tab=me");
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "",
      undefined,
    ]) {
      expect(safeCallbackPath(bad), String(bad)).toBe("/");
    }
  });
});
