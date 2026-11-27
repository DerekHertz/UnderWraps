import { appIcon } from "@/ui/appIcon";

/** The 192px app icon the web app manifest names (src/app/manifest.ts). */
export function GET() {
  return appIcon(192);
}
