"use server";

import { redirect } from "next/navigation";
import { getCurrentMember } from "@/auth/current";
import { getDb } from "@/db";
import { getMyFamily } from "@/family/queries";
import { refreshTabs } from "@/perf/tabCache";
import { isSeedEnabled, seedInput, seedList } from "./testSeed";

/**
 * Test mode only (e2e): seeds the signed-in member's list, and kids they manage, from the form's
 * JSON, then goes home. Refuses outright in any production build or server.
 */
export async function seedListAction(formData: FormData) {
  if (!isSeedEnabled()) throw new Error("Not found");
  const input = seedInput.parse(JSON.parse(String(formData.get("seed"))));
  const family = await getMyFamily();
  const member = family && (await getCurrentMember(family.id));
  if (!member) throw new Error("Sign in and join a family first");
  await seedList(await getDb(), member, input);
  refreshTabs();
  redirect("/");
}
