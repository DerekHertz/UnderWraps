"use server";

import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { isForeignKeyViolation } from "@/db/errors";
import { requireEditor } from "@/items/editor";
import { kidNameInput, memberIdInput } from "./input";
import { KIDS_PATH } from "./paths";
import { addKid, removeKid, renameKid } from "./store";

// Kids screen server actions. Each is a public POST endpoint: the adult comes from the session, the
// form's fields are parsed with zod, and the store only touches a kid that adult manages, so a kid
// id from the client names a target and never grants access. Anything else is a 404.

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

/** Add a kid (display name) to the signed-in adult's family, managed by them. */
export async function addKidAction(
  _previous: KidNameState,
  formData: FormData,
): Promise<KidNameState> {
  const manager = await requireEditor(KIDS_PATH);
  const parsed = nameFrom(formData);
  if (!parsed.ok) return parsed.state;
  // The manager left or was removed (#50) after requireEditor found them.
  await addKid(await getDb(), manager, parsed.name).catch((error: unknown) => {
    if (isForeignKeyViolation(error)) notFound();
    throw error;
  });
  refresh();
  return { status: "saved" };
}

/** Rename a kid the signed-in adult manages. */
export async function renameKidAction(
  _previous: KidNameState,
  formData: FormData,
): Promise<KidNameState> {
  const manager = await requireEditor(KIDS_PATH);
  const kidId = kidIdFrom(formData);
  const parsed = nameFrom(formData);
  if (!parsed.ok) return parsed.state;
  if (!(await renameKid(await getDb(), manager, kidId, parsed.name))) notFound();
  refresh();
  return { status: "saved" };
}

/** Remove a kid the signed-in adult manages, with their list and wishes, after the confirm step. */
export async function removeKidAction(formData: FormData): Promise<void> {
  const manager = await requireEditor(KIDS_PATH);
  const kidId = kidIdFrom(formData);
  if (!(await removeKid(await getDb(), manager, kidId))) notFound();
  refresh();
}
