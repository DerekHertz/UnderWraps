import { connection } from "next/server";
import { getDb } from "@/db";
import { sharedHealthCheck } from "@/db/health";

const health = sharedHealthCheck(() => getDb());

/**
 * Signed out (src/auth/paths.ts): is the database up, and are its applied migrations the ones this
 * build was made with? 200 `{ ok: true, db: "up", schema: "match" }`, else 503 with the part
 * that failed (src/db/health.ts). pnpm smoke:prod checks it before a deployment is promoted.
 *
 * It answers in fixed words only: no versions, environment, connection details, counts, family
 * data or driver errors. Requests to one instance share one check with a deadline
 * (sharedHealthCheck), so hammering it, or a stalled database, never piles up queries.
 */
export async function GET() {
  await connection(); // Request time only: a build never prerenders a health answer.
  const answer = await health();
  return Response.json(answer, {
    status: answer.ok ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
