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

  it("returns to same-site paths after sign-in, normalized", () => {
    expect(safeCallbackPath("/families/1?tab=me")).toBe("/families/1?tab=me");
    expect(safeCallbackPath("/join/abc123")).toBe("/join/abc123");
    expect(safeCallbackPath("/families/1#gifts")).toBe("/families/1#gifts");
    expect(safeCallbackPath("/a/../families/1")).toBe("/families/1");
    // Percent-encoded slashes and backslashes stay encoded: a path on this site, not a host.
    expect(safeCallbackPath("/%2F%2Fevil.example")).toBe("/%2F%2Fevil.example");
    expect(safeCallbackPath("/%5Cevil.example")).toBe("/%5Cevil.example");
    expect(safeCallbackPath("/%09/evil.example")).toBe("/%09/evil.example");
  });

  it("refuses anything that could leave the site", () => {
    const C = String.fromCharCode;
    for (const bad of [
      "https://evil.example",
      "http://evil.example/families/1",
      "javascript:alert(1)",
      "evil.example",
      "//evil.example",
      "///evil.example",
      "/\\evil.example",
      "\\/evil.example",
      "/\\/evil.example",
      `/${C(9)}/evil.example`,
      `/${C(10)}/evil.example`,
      `/${C(13)}/evil.example`,
      `/family${C(9)}/list`,
      `/family${C(0)}`,
      `/family${C(0x7f)}`,
      "/.//evil.example",
      "/%2e//evil.example",
      "/./\\evil.example",
      "",
      undefined,
      null,
      ["/families/1"],
    ]) {
      expect(safeCallbackPath(bad), JSON.stringify(bad)).toBe("/");
    }
  });
});
