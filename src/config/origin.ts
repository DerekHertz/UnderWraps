import "server-only";
import { headers } from "next/headers";

/** The origin people open links on: this request's host, as the browser (or proxy) sent it. */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}
