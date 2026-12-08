import "server-only";
import { and, eq } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { getDb } from "@/db";
import type { FamilyId, MemberId } from "@/db/ids";
import { members } from "@/db/schema";
import { insideViewerCache } from "@/perf/tabCache";
import { timed } from "@/perf/timing";
import { auth } from "./index";

export type CurrentUser = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
};

export type CurrentMember = typeof members.$inferSelect;

/**
 * A member who may act in their family: always an adult, as the session resolved them. Kids never
 * sign in, so a kid can't be one, and the type keeps a kid's row from being passed as an actor.
 */
export type AdultMember = { id: MemberId; familyId: FamilyId; kind: "adult" };

/** The only source of a user id: nothing takes one from the client. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // A session is checked against the clock and the database, so it can never be prerendered. A
  // tab's private cache (src/perf/tabCache.ts) only ever runs at request time, and refuses this.
  if (!insideViewerCache()) await connection();
  const user = (await timed("auth", () => auth()))?.user;
  if (!user?.id) return null;
  return {
    id: user.id,
    name: user.name ?? null,
    email: user.email ?? null,
    image: user.image ?? null,
  };
});

/**
 * Null if signed out or not in that family. This is the viewer every family-scoped read and write
 * starts from (claim redaction, #9).
 */
export const getCurrentMember = cache(async (familyId: FamilyId): Promise<CurrentMember | null> => {
  const user = await getCurrentUser();
  return user && memberOfUser(familyId, user.id);
});

/**
 * getCurrentMember() for a user id the caller already resolved with getCurrentUser(). The type
 * accepts any string, so never pass an id from anywhere else.
 */
export async function memberOfUser(
  familyId: FamilyId,
  userId: CurrentUser["id"],
): Promise<CurrentMember | null> {
  const db = await getDb();
  const [member] = await db
    .select()
    .from(members)
    .where(and(eq(members.familyId, familyId), eq(members.userId, userId)));
  return member ?? null;
}
