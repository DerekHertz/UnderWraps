import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sharedLink } from "@/links/extract";
import manifest from "./manifest";

describe("the web app manifest (#59)", () => {
  const m = manifest();

  it("is installable: name, standalone, start_url, and 192px and 512px PNG icons", () => {
    expect(m.name).toBeTruthy();
    expect(m.short_name).toBeTruthy();
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    const sizes = m.icons?.filter((i) => i.type === "image/png").map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    // Each icon is a route of its own (src/app/<file>/route.tsx), outside the sign-in proxy
    // because its path has a file extension.
    for (const icon of m.icons ?? []) {
      expect(icon.src).toMatch(/^\/[\w-]+\.png$/);
      const route = path.join(import.meta.dirname, icon.src.slice(1), "route.tsx");
      expect(existsSync(route), route).toBe(true);
    }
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
