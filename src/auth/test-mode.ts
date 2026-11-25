import { randomUUID } from "node:crypto";
import type { NextAuthConfig } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import { encode } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";
import type { Db } from "@/db";
import { users } from "@/db/schema";

export const TEST_PROVIDER_ID = "test-credentials";

/**
 * Fake users only: anything else is refused even in test mode. `@example.test` is for e2e users;
 * `@example.com` lets a developer sign in as someone from the demo seed (`pnpm db:seed`). Both
 * domains are reserved (RFC 2606), so neither is a real mailbox.
 */
const TEST_EMAIL = /^[a-z0-9._+-]+@example\.(?:test|com)$/;

export function isTestEmail(email: string): boolean {
  return TEST_EMAIL.test(email);
}

export type AuthEnv = {
  NODE_ENV?: string;
  AUTH_TEST_MODE?: string;
  /** "1" in an app built by `next build` (next.config.ts), whatever NODE_ENV was. */
  GIFT_PRODUCTION_BUILD?: string;
};

/**
 * The environment isTestAuthEnabled reads. Each is a literal `process.env.X`, so a production
 * build inlines its build-time value: NODE_ENV as "production" and GIFT_PRODUCTION_BUILD as "1".
 */
export function processAuthEnv(): AuthEnv {
  return {
    NODE_ENV: process.env.NODE_ENV,
    AUTH_TEST_MODE: process.env.AUTH_TEST_MODE,
    GIFT_PRODUCTION_BUILD: process.env.GIFT_PRODUCTION_BUILD,
  };
}

/**
 * Test-only sign-in (Playwright signs in as fake users without Google). On only when
 * AUTH_TEST_MODE=1 and this is not a production build or server, whatever else is set.
 */
export function isTestAuthEnabled(env: AuthEnv): boolean {
  return (
    env.AUTH_TEST_MODE === "1" && env.GIFT_PRODUCTION_BUILD !== "1" && env.NODE_ENV !== "production"
  );
}

/**
 * Config added in test mode: a Credentials provider that signs in (and creates on first use) any
 * fake user. Auth.js issues a JWT for credentials sign-ins, so the jwt callback opens a
 * real database session and `encode` hands its token to the cookie instead: test users then go
 * through exactly the same session lookup as Google users.
 */
export function testAuthConfig(
  db: Db,
  adapter: Adapter,
  maxAgeSeconds: number,
): Pick<NextAuthConfig, "providers" | "callbacks" | "jwt"> {
  return {
    providers: [
      Credentials({
        id: TEST_PROVIDER_ID,
        name: "Test user",
        credentials: { email: { label: "Email", type: "email" }, name: { label: "Name" } },
        async authorize(input) {
          const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
          if (!isTestEmail(email)) return null;
          const name =
            typeof input.name === "string" && input.name.trim()
              ? input.name.trim()
              : email.split("@")[0];
          const [user] = await db
            .insert(users)
            .values({ email, name })
            .onConflictDoUpdate({ target: users.email, set: { name } })
            .returning();
          return { id: user.id, name: user.name, email: user.email, image: user.image };
        },
      }),
    ],
    callbacks: {
      async jwt({ token, user, account }) {
        if (account?.provider === TEST_PROVIDER_ID && user?.id) {
          const sessionToken = randomUUID();
          await adapter.createSession!({
            sessionToken,
            userId: user.id,
            expires: new Date(Date.now() + maxAgeSeconds * 1000),
          });
          return { ...token, sessionToken };
        }
        return token;
      },
    },
    jwt: {
      encode: async (params) =>
        typeof params.token?.sessionToken === "string" ? params.token.sessionToken : encode(params),
    },
  };
}
