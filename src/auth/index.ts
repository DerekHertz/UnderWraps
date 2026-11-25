import "server-only";
import NextAuth from "next-auth";
import { getDb } from "@/db";
import { buildAuthConfig } from "./config";
import { processAuthEnv } from "./test-mode";

// Lazy config: the database opens on the first auth call, never at import or build time.
export const { handlers, auth, signIn, signOut } = NextAuth(async () =>
  buildAuthConfig({ db: await getDb(), env: processAuthEnv() }),
);
