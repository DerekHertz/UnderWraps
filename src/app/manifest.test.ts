import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME } from "@/config/app";
import { sharedLink } from "@/links/extract";
import manifest from "./manifest";

describe("the web app manifest (#59)", () => {
  const m = manifest();

  it("is installable: name, standalone, start_url, and 192px and 512px PNG icons", () => {
    expect(m.name).toBe(APP_NAME);
    // Under 12 characters, so a launcher shows it whole (#65).
    expect(m.short_name).toBe("Under Wraps");
    expect(m.short_name!.length).toBeLessThanOrEqual(12);
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    const sizes = m.icons?.filter((i) => i.type === "image/png").map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    // Each icon is a file in public/ (written by `pnpm brand:assets`), outside the sign-in proxy
    // because its path has a file extension.
    for (const icon of m.icons ?? []) {
      expect(icon.src).toMatch(/^\/[\w-]+\.png$/);
      const file = path.join(import.meta.dirname, "..", "..", "public", icon.src.slice(1));
      expect(existsSync(file), file).toBe(true);
    }
  });

  it("has an 'any' and a 'maskable' 512px icon, each its own drawing (#65)", () => {
    const icons = m.icons ?? [];
    const any = icons.find((i) => i.purpose === "any" && i.sizes === "512x512");
    const maskable = icons.find((i) => i.purpose === "maskable" && i.sizes === "512x512");
    expect(any).toBeDefined();
    expect(maskable).toBeDefined();
    // A maskable icon is cropped to the launcher's shape; the 'any' one keeps its rounded tile.
    expect(maskable!.src).not.toBe(any!.src);
  });

  it("takes its colours from the page: oat behind the splash and the status bar", () => {
    expect(m.background_color).toBe("#f6f2ea");
    expect(m.theme_color).toBe("#f6f2ea");
  });

  it("is a share target: GET /add with url and text", () => {
    expect(m.share_target).toEqual({
      action: "/add",
      method: "GET",
      params: { url: "url", text: "text" },
    });
  });

  it("names exactly the params /add reads", () => {
    const params = m.share_target!.params;
    const shared = sharedLink({
      [params.url!]: "",
      [params.text!]: "Look at this https://shop.example/mug",
    });
    expect(shared).toEqual({ kind: "link", url: "https://shop.example/mug" });
  });
});
