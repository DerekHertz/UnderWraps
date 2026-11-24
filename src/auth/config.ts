import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import type { Db } from "@/db";
import { SIGN_IN_PATH } from "./paths";
import { authAdapter } from "./adapter";
import { isTestAuthEnabled, testAuthConfig, type AuthEnv } from "./test-mode";

const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Auth.js config: Google sign-in with database sessions (a row in `sessions`, an opaque token in
 * the cookie), plus the test-only provider when isTestAuthEnabled(env). Google's client id and
 * secret come from AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET, read by Auth.js itself.
 */
export function buildAuthConfig({ db, env }: { db: Db; env: AuthEnv }): NextAuthConfig {
  const adapter = authAdapter(db);
  const test = isTestAuthEnabled(env)
    ? testAuthConfig(db, adapter, SESSION_MAX_AGE_SECONDS)
    : undefined;
  return {
    adapter,
    providers: [Google, ...(test?.providers ?? [])],
    session: { strategy: "database", maxAge: SESSION_MAX_AGE_SECONDS },
    pages: { signIn: SIGN_IN_PATH, error: SIGN_IN_PATH },
    jwt: test?.jwt,
    callbacks: {
      ...test?.callbacks,
      // Like the default, plus the user id that getCurrentUser() needs. Never spread `session`:
      // it is the database row, and its sessionToken must not reach /api/auth/session.
      session: ({ session, user }) => ({
        user: { id: user.id, name: user.name, email: user.email, image: user.image },
        expires: session.expires,
      }),
    },
  };
}
