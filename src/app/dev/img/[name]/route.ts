import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { isDevUiEnabled } from "../../gate";

const DIR = path.join(process.cwd(), "mockups", "under-wraps-r2", "_shared", "img");

/**
 * The mockups' placeholder product photos (Unsplash, see their SOURCES.md), for the /dev gallery's
 * fake wishes, so its screens line up with the mockups. Read from the mockups folder, never copied
 * into public/. Gated like every /dev page; a name that isn't a plain `word-word.jpg` is a 404.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/dev/img/[name]">) {
  const env = { NODE_ENV: process.env.NODE_ENV, GIFT_DEV_UI: process.env.GIFT_DEV_UI };
  const { name } = await ctx.params;
  if (!isDevUiEnabled(env) || !/^[a-z-]+\.jpg$/.test(name)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const body = await readFile(path.join(DIR, name));
    return new Response(new Uint8Array(body), {
      headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
