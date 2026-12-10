import { describe, expect, it } from "vitest";
import { isPublicPath, safeCallbackPath, signInRedirectPath } from "./paths";

describe("sign-in guard paths", () => {
  it("lets signed-out visitors open sign-in, invite links, the dev gallery, Auth.js and health", () => {
    for (const path of [
      "/sign-in",
      "/join/abc123",
      "/dev",
      "/dev/ui/list",
      "/api/auth/signin",
      "/api/health",
    ]) {
      expect(isPublicPath(path), path).toBe(true);
    }
  });

  it("guards everything else, including look-alike paths", () => {
    for (const path of [
      "/",
      "/families/1",
      "/sign-in-x",
      "/join",
      "/joined/x",
      "/developer",
      "/api/health/x",
      "/api/healthz",
      "/api/health-check",
      "/api",
    ]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it("sends a signed-out visit back where it started after sign-in", () => {
    expect(signInRedirectPath("/", "")).toBe("/sign-in");
    expect(signInRedirectPath("/families/1", "?tab=me")).toBe(
      "/sign-in?callbackUrl=%2Ffamilies%2F1%3Ftab%3Dme",
    );
  });

  // The demo records no viewer key, so a sign-in never lands there (DER-107).
  it("sends a sign-in aimed at the public demo home instead", () => {
    for (const demo of [
      "/demo",
      "/demo?x=1",
      "/demo/",
      "/demo//",
      "/demo#claims",
      "/demo/?x=1",
      "/DEMO",
      "/%64emo",
      "/a/../demo",
      "/./demo",
    ]) {
      expect(safeCallbackPath(demo), demo).toBe("/");
    }
    // Neighbours of the demo are ordinary callbacks.
    expect(safeCallbackPath("/demos")).toBe("/demos");
    expect(safeCallbackPath("/demo/x")).toBe("/demo/x");
    expect(safeCallbackPath("/x/demo")).toBe("/x/demo");
    expect(safeCallbackPath("/families/1?from=/demo")).toBe("/families/1?from=/demo");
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
      // The validator's own stand-in host: these resolve to its origin, so only the raw input gives
      // them away (a leading "//", or "/" followed by a backslash).
      "//app.invalid/join/review",
      "//app.invalid",
      "/\\app.invalid/join/review",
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

  // The result is "/" or a path on this site that starts with exactly one "/", whatever origin the
  // app runs on, and it passes validation again unchanged.
  it("only ever returns a same-site path, for any mix of hostile pieces", () => {
    const C = String.fromCharCode;
    const pieces = [
      "/",
      "//",
      "\\",
      "/\\",
      ".",
      "..",
      "./",
      "%2e",
      "%2F",
      "%5C",
      "@",
      ":",
      "?",
      "#",
      "app.invalid",
      "evil.example",
      "/join",
      "https:",
      "javascript:",
      " ",
      C(9),
      C(10),
      C(0),
    ];
    const origins = ["https://gifts.example", "http://app.invalid", "http://localhost:3000"];
    let accepted = 0;
    for (const a of pieces) {
      for (const b of pieces) {
        for (const c of pieces) {
          const input = a + b + c;
          const out = safeCallbackPath(input);
          if (out === "/") continue;
          accepted++;
          const label = JSON.stringify(input);
          // Two leading slashes or backslashes name a host, never a path here.
          expect(/^[/\\]{2}/.test(input), label).toBe(false);
          expect(out.startsWith("/") && !/^\/[/\\]/.test(out), label).toBe(true);
          expect(/[\u0000- \u007f\\]/.test(out), label).toBe(false);
          for (const origin of origins) {
            expect(new URL(out, origin).origin, `${label} on ${origin}`).toBe(origin);
          }
          expect(safeCallbackPath(out), label).toBe(out);
        }
      }
    }
    // The table must exercise the accepting branch too, or the loop proves nothing.
    expect(accepted).toBeGreaterThan(100);
  });
});

describe("a share to /add, signed out (#59)", () => {
  it("comes back to the same /add link after sign-in, and only on this site", () => {
    const shared = `/add?${new URLSearchParams({ url: "https://shop.example/mug?a=1&b=2", text: "Look! https://x.example/" })}`;
    const [pathname, search] = [shared.slice(0, 4), shared.slice(4)];
    const signIn = signInRedirectPath(pathname, search);
    const callback = new URL(signIn, "http://app.invalid").searchParams.get("callbackUrl");
    expect(callback).toBe(shared);
    expect(safeCallbackPath(callback)).toBe(shared);
    const back = new URL(safeCallbackPath(callback), "https://gifts.example");
    expect(back.origin).toBe("https://gifts.example");
    expect(back.pathname).toBe("/add");
    expect(back.searchParams.get("url")).toBe("https://shop.example/mug?a=1&b=2");
  });

  it("/add is not public: the proxy sends a signed-out share to sign-in", () => {
    expect(isPublicPath("/add")).toBe(false);
    expect(isPublicPath("/my-list/import")).toBe(false);
    expect(isPublicPath("/help/share")).toBe(false);
  });
});
