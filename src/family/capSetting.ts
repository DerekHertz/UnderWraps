import { isTestAuthEnabled, processAuthEnv, type AuthEnv } from "@/auth/test-mode";
import { FAMILY_CAP } from "./cap";

export type CapEnv = AuthEnv & { E2E_FAMILY_CAP?: string };

function processCapEnv(): CapEnv {
  return { ...processAuthEnv(), E2E_FAMILY_CAP: process.env.E2E_FAMILY_CAP };
}

/**
 * The cap the Create family form applies: FAMILY_CAP, except under the test-only sign-in, where
 * E2E_FAMILY_CAP (a whole number) replaces it so the e2e server's many families don't fill it. A
 * production build inlines NODE_ENV and GIFT_PRODUCTION_BUILD, so test sign-in is off there and no
 * variable or request can change the cap (src/auth/test-mode.ts).
 */
export function familyCap(env: CapEnv = processCapEnv()): number {
  if (!isTestAuthEnabled(env)) return FAMILY_CAP;
  const raw = env.E2E_FAMILY_CAP;
  return raw && /^\d{1,9}$/.test(raw) ? Number(raw) : FAMILY_CAP;
}
