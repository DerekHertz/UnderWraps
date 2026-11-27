import { appIcon } from "@/ui/appIcon";

/** The 512px app icon the web app manifest names (src/app/manifest.ts). */
export function GET() {
  return appIcon(512);
}
