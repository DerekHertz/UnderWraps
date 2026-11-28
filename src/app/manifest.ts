import type { MetadataRoute } from "next";
import { BRAND } from "@/brand/mark";
import { APP_DESCRIPTION, APP_NAME } from "@/config/app";
import { ADD_PATH } from "@/drafts/paths";

/**
 * The web app manifest (#59): installable from Chrome on Android, and once installed, a share
 * target. Sharing a link from any app opens GET /add?url=...&text=...; /add takes `url`, or the
 * first link in `text` when an app shares text only. No service worker: Chrome doesn't need one to
 * install, and nothing here works offline. The icons are files in public/ drawn from the mark
 * (src/brand/, `pnpm brand:assets`): "any" on a rounded tile, "maskable" full-bleed with the bundle
 * inside the 80% safe circle.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: APP_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    // The splash screen: the cobalt icon on the page's oat. The status bar matches the header.
    background_color: BRAND.bg,
    theme_color: BRAND.bg,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: {
      action: ADD_PATH,
      method: "GET",
      params: { url: "url", text: "text" },
    },
  };
}
