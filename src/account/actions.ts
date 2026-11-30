"use server";

import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requireEditor } from "@/items/editor";
import { memberIdInput } from "@/kids/input";
import { refreshTabs } from "@/perf/tabCache";
import { displayNameInput } from "./input";
import { ACCOUNT_PATH } from "./paths";
import { renameSelf } from "./store";

// Account server actions. Each is a public POST endpoint: the adult comes from the session and the
// form's fields are parsed with zod. A member id from the client only says which row the form was
// shown for; one that isn't the session's own member is a 404.

export type DisplayNameState =
  { status: "idle" } | { status: "invalid"; error: string; name: string } | { status: "saved" };

/** Change your display name in your family. */
export async function renameSelfAction(
  _previous: DisplayNameState,
  formData: FormData,
): Promise<DisplayNameState> {
  const me = await requireEditor(ACCOUNT_PATH);
  const memberId = memberIdInput.safeParse(formData.get("memberId"));
  if (!memberId.success) notFound();
  const raw = formData.get("name");
  const name = displayNameInput.safeParse(raw);
  if (!name.success) {
    return {
      status: "invalid",
      error: name.error.issues[0].message,
      name: typeof raw === "string" ? raw : "",
    };
  }
  if (!(await renameSelf(await getDb(), me, memberId.data, name.data))) notFound();
  refreshTabs();
  return { status: "saved" };
}
