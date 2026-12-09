"use server";

import { notFound, redirect } from "next/navigation";
import { getCurrentMember, getCurrentUser } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { ACCOUNT_PATH } from "@/account/paths";
import { getDb } from "@/db";
import { requireEditor } from "@/items/editor";
import { memberIdInput } from "@/kids/input";
import { memberPath } from "@/lists/paths";
import { refreshTabs } from "@/perf/tabCache";
import { familyCap } from "./capSetting";
import { confirmNameInput, familyIdInput, familyNameInput, inviteTokenInput } from "./input";
import {
  createFamilyWithOwner,
  joinByInvite,
  leaveFamily,
  removeMember,
  rotateInvite,
  type BlockingKid,
} from "./store";

// Family server actions. Each is a public POST endpoint: it reads the user from the session,
// parses its form fields with zod, and checks membership before touching a family.

export type CreateFamilyState = { error?: string; name?: string };

/**
 * Create family form (useActionState). On success, home; past the cap, home too, which then shows
 * the waitlist; on bad input, the error to show.
 */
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
  await createFamilyWithOwner(await getDb(), user, name.data, { cap: familyCap() });
  refreshTabs();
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
  refreshTabs();
  redirect(decision.status === "member" ? "/" : invitePath);
}

/** Reset link on /settings: revokes the family's invite link and makes a new one. Members only. */
export async function resetInvite(formData: FormData) {
  const familyId = familyIdInput.safeParse(formData.get("familyId"));
  if (!familyId.success) notFound();
  const me = await getCurrentMember(familyId.data);
  if (!me) notFound();
  // Null when a leave, remove or family deletion got there first.
  if (!(await rotateInvite(await getDb(), familyId.data, me.id))) notFound();
  refreshTabs();
  redirect("/settings");
}

export type LeaveState =
  | { status: "idle" }
  | { status: "blocked"; kids: BlockingKid[] }
  /** The last adult: type the family's name. `mismatch` when `typed` didn't match it. */
  | { status: "confirm"; familyName: string; typed: string; mismatch: boolean }
  /** A request still on the previous release got in the way: nothing happened; the page re-renders. */
  | { status: "retry" }
  /**
   * You confirmed deleting the family as its last adult, but someone joined first: you left, and
   * the family stays for them. A notice says so (LeftFamilyKept), over the refreshed page.
   */
  | { status: "left_family_kept" };

/**
 * Leave your family (the confirm sheet on /account). The sheet sends the membership it was
 * rendered for, and anything but the signed-in user's current one is a 404 with nothing deleted.
 * On success, the no-family home (or, when the family outlived a confirmed delete, a sheet that
 * says so). Otherwise what the sheet should show instead: the kids blocking
 * you, the family-name confirmation, or (the family changed meanwhile) the page as it is now.
 */
export async function leaveFamilyAction(
  _previous: LeaveState,
  formData: FormData,
): Promise<LeaveState> {
  const user = await getCurrentUser();
  if (!user) redirect(signInRedirectPath(ACCOUNT_PATH, ""));
  const memberId = memberIdInput.safeParse(formData.get("memberId"));
  if (!memberId.success) notFound();
  const typed = confirmNameInput.parse(formData.get("confirmName"));
  const result = await leaveFamily(await getDb(), user.id, memberId.data, typed);
  switch (result.status) {
    case "left":
      // A typed name means the sheet asked to delete the family: tell them it's still there, and
      // bring the page under the notice up to date (you're not in a family any more).
      if (typed !== null) {
        refreshTabs();
        return { status: "left_family_kept" };
      }
      refreshTabs();
      redirect("/");
    case "family_deleted":
      refreshTabs();
      redirect("/");
    case "not_member":
      notFound();
    case "blocked":
      return { status: "blocked", kids: result.kids };
    case "confirm_family_delete":
      return {
        status: "confirm",
        familyName: result.family.name,
        typed: typed ?? "",
        mismatch: typed !== null,
      };
    case "retry":
      refreshTabs();
      return { status: "retry" };
  }
}

export type RemoveMemberState =
  | { status: "idle" }
  | { status: "blocked"; kids: BlockingKid[] }
  /** A request still on the previous release got in the way: nothing happened; the page re-renders. */
  | { status: "retry" };

/**
 * Remove an adult from the family (the confirm sheet on their page). The family's creator only;
 * anyone else, and any id that isn't another adult in the family, is a 404.
 */
export async function removeMemberAction(
  _previous: RemoveMemberState,
  formData: FormData,
): Promise<RemoveMemberState> {
  const memberId = memberIdInput.safeParse(formData.get("memberId"));
  const actor = await requireEditor(memberId.success ? memberPath(memberId.data) : "/");
  if (!memberId.success) notFound();
  const result = await removeMember(await getDb(), actor, memberId.data);
  if (result.status === "not_found") notFound();
  if (result.status === "blocked") return { status: "blocked", kids: result.kids };
  if (result.status === "retry") {
    refreshTabs();
    return { status: "retry" };
  }
  refreshTabs();
  redirect("/");
}
