import "server-only";
import NextAuth from "next-auth";
import { getDb } from "@/db";
import { buildAuthConfig } from "./config";

// Lazy config: the database opens on the first auth call, never at import or build time.
// NODE_ENV is read as a literal so a production build inlines "production" (test auth stays off).
export const { handlers, auth, signIn, signOut } = NextAuth(async () =>
  buildAuthConfig({
    db: await getDb(),
    env: { NODE_ENV: process.env.NODE_ENV, AUTH_TEST_MODE: process.env.AUTH_TEST_MODE },
  }),
);
