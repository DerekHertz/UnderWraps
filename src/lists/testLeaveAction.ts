"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getCurrentMember } from "@/auth/current";
import { getDb } from "@/db";
import { members } from "@/db/schema";
import { getMyFamily } from "@/family/queries";
import { isSeedEnabled } from "./testSeed";

/**
 * Test mode only (e2e): the signed-in member leaves their family. Their member row goes, and their
 * list, claims and chip-ins with it; the session stays, as it would for someone who left on
 * another device. Stands in for #50's leave flow until it lands. Refuses outright in any
 * production build or server.
 */
export async function leaveFamilyAction() {
  if (!isSeedEnabled()) throw new Error("Not found");
  const family = await getMyFamily();
  const member = family && (await getCurrentMember(family.id));
  if (!member) throw new Error("Sign in and join a family first");
  await (await getDb()).delete(members).where(eq(members.id, member.id));
  redirect("/");
}
