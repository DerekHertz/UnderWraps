import { DrizzleAdapter } from "@auth/drizzle-adapter";
import type { Adapter } from "next-auth/adapters";
import type { Db } from "@/db";
import { accounts, sessions, users } from "@/db/schema";

/**
 * The Drizzle adapter on our tables, keeping only what the app needs from Google: the Google
 * account id (accounts.provider_account_id) and the profile's name, email and image (users).
 * OAuth tokens are dropped before they reach the database; nothing calls Google after sign-in.
 */
export function authAdapter(db: Db): Adapter {
  const adapter = DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
  });
  return {
    ...adapter,
    linkAccount: ({ userId, type, provider, providerAccountId }) =>
      adapter.linkAccount!({ userId, type, provider, providerAccountId }),
  };
}
