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
 */
export async function POST(request: Request) {
  if (!isSeedEnabled()) return notFound();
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
