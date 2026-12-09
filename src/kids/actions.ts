"use server";

import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireEditor } from "@/items/editor";
import { refreshTabs } from "@/perf/tabCache";
import { kidNameInput, memberIdInput } from "./input";
import { KIDS_PATH } from "./paths";
import { addKid, removeKid, renameKid } from "./store";

// The adult comes from the session (requireEditor). Rename and remove touch only a kid that adult
// already manages, so a kid id from the client names a target and never grants access.

export type KidNameState =
  { status: "idle" } | { status: "invalid"; error: string; name: string } | { status: "saved" };

function nameFrom(formData: FormData) {
  const raw = formData.get("name");
  const name = kidNameInput.safeParse(raw);
  if (name.success) return { ok: true as const, name: name.data };
  const state: KidNameState = {
    status: "invalid",
    error: name.error.issues[0].message,
    name: typeof raw === "string" ? raw : "",
  };
  return { ok: false as const, state };
}

function kidIdFrom(formData: FormData) {
  const kidId = memberIdInput.safeParse(formData.get("kidId"));
  if (!kidId.success) notFound();
  return kidId.data;
}

export async function addKidAction(
  _previous: KidNameState,
  formData: FormData,
): Promise<KidNameState> {
  const manager = await requireEditor(KIDS_PATH);
  const parsed = nameFrom(formData);
  if (!parsed.ok) return parsed.state;
  if (!(await addKid(await getDb(), manager, parsed.name))) notFound();
  refreshTabs();
  return { status: "saved" };
}

export async function renameKidAction(
  _previous: KidNameState,
  formData: FormData,
): Promise<KidNameState> {
  const manager = await requireEditor(KIDS_PATH);
  const kidId = kidIdFrom(formData);
  const parsed = nameFrom(formData);
  if (!parsed.ok) return parsed.state;
  if (!(await renameKid(await getDb(), manager, kidId, parsed.name))) notFound();
  refreshTabs();
  return { status: "saved" };
}

export async function removeKidAction(formData: FormData): Promise<void> {
  const manager = await requireEditor(KIDS_PATH);
  const kidId = kidIdFrom(formData);
  if (!(await removeKid(await getDb(), manager, kidId))) notFound();
  refreshTabs();
}
