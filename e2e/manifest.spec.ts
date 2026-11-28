import { expect, test } from "@playwright/test";

// The web app manifest (#59) as Chrome fetches it from the production build: signed out, the
// manifest and its icons are served (no sign-in redirect), the pages link to it, and its
// share_target sends shares to /add as a GET with `url` and `text`.

test("the manifest is served, linked, installable and a share target", async ({
  page,
  request,
}) => {
  await page.goto("/sign-in");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBe("/manifest.webmanifest");

  const response = await request.get(href!, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/application\/manifest\+json/);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: expect.any(String),
    short_name: expect.any(String),
    start_url: "/",
    scope: "/",
    display: "standalone",
    share_target: { action: "/add", method: "GET", params: { url: "url", text: "text" } },
  });

  const sizes = new Set<string>();
  for (const icon of manifest.icons as { src: string; sizes: string; type: string }[]) {
    const image = await request.get(icon.src, { maxRedirects: 0 });
    expect(image.status(), icon.src).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/png");
    const png = await image.body();
    // PNG signature, then the IHDR width and height.
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(`${w}x${h}`).toBe(icon.sizes);
    sizes.add(icon.sizes);
  }
  expect([...sizes].sort()).toEqual(["192x192", "512x512"]);
});

test("a share to /add, signed out, goes to sign-in with the share as the way back", async ({
  page,
}) => {
  const shared = `/add?${new URLSearchParams({ url: "", text: "Look https://shop.example/mug" })}`;
  await page.goto(shared);
  await expect(page).toHaveURL(/\/sign-in\?/);
  expect(new URL(page.url()).searchParams.get("callbackUrl")).toBe(shared);
});
