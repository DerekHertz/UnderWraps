"use server";

import { notFound, redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import { familyIdInput, familyNameInput, inviteTokenInput } from "./input";
import { createFamilyWithOwner, joinByInvite, rotateInvite } from "./store";

// Family server actions. Each is a public POST endpoint: it reads the user from the session,
// parses its form fields with zod, and checks membership before touching a family.

export type CreateFamilyState = { error?: string; name?: string };

/** Create family form (useActionState). On success, home; on bad input, the error to show. */
export async function createFamily(
  _previous: CreateFamilyState,
  formData: FormData,
): Promise<CreateFamilyState> {
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath("/", ""));
  const name = familyNameInput.safeParse(formData.get("name"));
  if (!name.success) {
    const raw = formData.get("name");
    return { error: name.error.issues[0].message, name: typeof raw === "string" ? raw : "" };
  }
  await createFamilyWithOwner(await getDb(), user, name.data);
  redirect("/");
}

/** Join button on /join/[token]. Home once a member; otherwise back to the invite page. */
export async function joinFamily(formData: FormData) {
  const raw = formData.get("token");
  const invitePath = typeof raw === "string" ? `/join/${encodeURIComponent(raw)}` : "/";
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath(invitePath, ""));
  const token = inviteTokenInput.safeParse(raw);
  if (!token.success) redirect(invitePath);
  const decision = await joinByInvite(await getDb(), user, token.data);
  redirect(decision.status === "member" ? "/" : invitePath);
}

/** Reset link on /settings: revokes the family's invite link and makes a new one. Members only. */
export async function resetInvite(formData: FormData) {
  const familyId = familyIdInput.safeParse(formData.get("familyId"));
  if (!familyId.success) notFound();
  const me = await getCurrentMember(familyId.data);
  if (!me) notFound();
  await rotateInvite(await getDb(), familyId.data, me.id);
  redirect("/settings");
}
