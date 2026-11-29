import { connection } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { seedFamily, seedFamilyInput } from "@/family/testSeedFamily";
import { isSeedEnabled } from "@/lists/testSeed";

/**
 * Test mode only (e2e, #73): POST a family as JSON (src/family/testSeedFamily.ts), get back each
 * adult's member id and a session token for a fake user. Otherwise a 404 for every method, like
 * the other /test/* routes. The proxy wants a session cookie on any /test/* request and checks
 * only that one is there: e2e/seed.ts sends a placeholder.
 *
 * A same-site page on another port can send that cookie along, so before the body is read a
 * request must be JSON (a form post can't be) and, if a browser names an Origin, come from this
 * server's own. e2e/seed.ts sends JSON and no Origin.
 */
export async function POST(request: Request) {
  if (!isSeedEnabled()) return notFound();
  if (mediaType(request) !== "application/json") {
    return Response.json({ error: "Send the family as application/json." }, { status: 415 });
  }
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== new URL(request.url).origin) {
    return Response.json({ error: "Cross-origin requests are refused." }, { status: 403 });
  }
  const input = seedFamilyInput.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return Response.json({ error: z.prettifyError(input.error) }, { status: 400 });
  }
  return Response.json(await seedFamily(await getDb(), input.data));
}

/** Nothing to GET, in test mode or not. Dynamic, so a build never prerenders a response for it. */
export async function GET() {
  await connection();
  return notFound();
}

function notFound() {
  return new Response("Not found", { status: 404 });
}

/** `application/json; charset=utf-8` → `application/json`. */
function mediaType(request: Request) {
  return (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
}
