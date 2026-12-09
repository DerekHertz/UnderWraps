import { randomUUID } from "node:crypto";
import type { NextAuthConfig } from "next-auth";
import { eq, sql } from "drizzle-orm";
import { encode } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";
import type { Db } from "@/db";
import { accounts, sessions, users } from "@/db/schema";
import { DEMO_ADULTS } from "@/seed/data";

export const TEST_PROVIDER_ID = "test-credentials";

/**
 * Fake users only, even in test mode: `@example.test` addresses by pattern, plus the exact
 * `@example.com` addresses in DEMO_ADULTS. Both domains are reserved (RFC 2606). Matching is
 * exact: the submitted string is never trimmed or lowercased.
 */
const E2E_EMAIL = /^[a-z0-9._+-]+@example\.test$/;
const SEED_EMAILS: ReadonlySet<string> = new Set(DEMO_ADULTS.map((a) => a.email));

export function isTestEmail(email: string): boolean {
  return isE2eEmail(email) || SEED_EMAILS.has(email);
}

/** An e2e user only (`@example.test`), never a demo seed adult: for routes that create users. */
export function isE2eEmail(email: string): boolean {
  return E2E_EMAIL.test(email);
}

export type AuthEnv = {
  NODE_ENV?: string;
  AUTH_TEST_MODE?: string;
  /** "1" in an app built by `next build` (next.config.ts), whatever NODE_ENV was. */
  GIFT_PRODUCTION_BUILD?: string;
};

/**
 * Each is a literal `process.env.X`, so a production build inlines its build-time value: NODE_ENV
 * as "production" and GIFT_PRODUCTION_BUILD as "1".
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
 * Never signs in as a user with a linked account, so a fake address someone also used with Google
 * stays theirs. Auth.js issues a JWT for credentials sign-ins, so the jwt callback opens a real
 * database session and `encode` hands its token to the cookie: the same lookup as Google users.
 */
export function testAuthConfig(
  db: Db,
  maxAgeSeconds: number,
): Pick<NextAuthConfig, "providers" | "callbacks" | "jwt"> {
  return {
    providers: [
      Credentials({
        id: TEST_PROVIDER_ID,
        name: "Test user",
        credentials: { email: { label: "Email", type: "email" }, name: { label: "Name" } },
        async authorize(input) {
          const email = typeof input.email === "string" ? input.email : "";
          if (!isTestEmail(email)) return null;
          const name =
            typeof input.name === "string" && input.name.trim()
              ? input.name.trim()
              : email.split("@")[0];
          // One upsert inserts the user, or updates the name if its linked-account check passes; a
          // skipped update returns no row. createTestSession() checks again under the user-row
          // lock before it opens a session.
          const [user] = await db
            .insert(users)
            .values({ email, name })
            .onConflictDoUpdate({
              target: users.email,
              set: { name },
              setWhere: sql`not exists (select 1 from ${accounts} where ${accounts.userId} = ${users.id})`,
            })
            .returning();
          if (!user) return null;
          return { id: user.id, name: user.name, email: user.email, image: user.image };
        },
      }),
    ],
    callbacks: {
      async jwt({ token, user, account }) {
        if (account?.provider === TEST_PROVIDER_ID && user?.id) {
          const expires = new Date(Date.now() + maxAgeSeconds * 1000);
          return { ...token, sessionToken: await createTestSession(db, user.id, expires) };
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

export class LinkedAccountError extends Error {
  constructor() {
    super("Test sign-in refused: this user has a linked account.");
    this.name = "LinkedAccountError";
  }
}

/**
 * Opens a session only while the user has zero `accounts` rows. Locking the user row orders this
 * against linking an account, whose insert key-share-locks the same row: a link that commits first
 * is seen by the check, and one that commits later waits until the session exists.
 */
export function createTestSession(db: Db, userId: string, expires: Date): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const [linked] = await tx
      .select({ userId: accounts.userId })
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .limit(1);
    if (linked) throw new LinkedAccountError();
    const sessionToken = randomUUID();
    await tx.insert(sessions).values({ sessionToken, userId, expires });
    return sessionToken;
  });
}
