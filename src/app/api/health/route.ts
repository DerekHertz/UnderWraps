import { connection } from "next/server";
import { getDb } from "@/db";
import { checkHealth, HEALTH_REUSE_MS, type Health } from "@/db/health";

let last: { at: number; health: Promise<Health> } | undefined;

/**
 * Signed out (src/auth/paths.ts): is the database up, and is its newest applied migration the one
 * this build was made with? 200 `{ ok: true, db: "up", schema: "match" }`, else 503 with the part
 * that failed (src/db/health.ts). pnpm smoke:prod checks it before a deployment is promoted.
 *
 * It answers in fixed words only: no versions, environment, connection details, counts, family
 * data or driver errors. Requests to one instance share one check, in flight or finished within
 * HEALTH_REUSE_MS, so hammering it reaches the database at most once per instance in that window.
 */
export async function GET() {
  await connection(); // Request time only: a build never prerenders a health answer.
  const now = Date.now();
  if (!last || now - last.at >= HEALTH_REUSE_MS) last = { at: now, health: checkHealth(getDb) };
  const health = await last.health;
  return Response.json(health, {
    status: health.ok ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
