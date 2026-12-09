import { DrizzleAdapter } from "@auth/drizzle-adapter";
import type { Adapter } from "next-auth/adapters";
import type { Db } from "@/db";
import { accounts, sessions, users } from "@/db/schema";

/**
 * Keeps only the Google account id and the profile's name, email and image. OAuth tokens are
 * dropped before they reach the database; nothing calls Google after sign-in.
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
