import "server-only";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import type { AdultMember } from "@/auth/current";
import type { EditableList } from "@/items/can-edit-list";
import { requireEditor, requireKidList, requireListOfMember } from "@/items/editor";
import type { Kid } from "@/kids/store";
import { kidImportPath, MY_LIST_IMPORT_PATH } from "./paths";
import { countDrafts, draftsOnList, type Draft } from "./store";

/**
 * The list an import works on, for the signed-in editor: their own (`kidId` absent), or a kid's
 * they manage. Signed out goes to sign-in and back to the import screen; anyone else is a 404.
 */
export async function requireImportList(
  kidId: MemberId | null,
): Promise<{ editor: AdultMember; list: EditableList; kid: Kid | null }> {
  if (kidId === null) {
    const editor = await requireEditor(MY_LIST_IMPORT_PATH);
    return { editor, list: await requireListOfMember(editor, editor.id), kid: null };
  }
  const { editor, kid, list } = await requireKidList(
    kidId,
    kidImportPath(kidId),
    MY_LIST_IMPORT_PATH,
  );
  return { editor, list, kid };
}

/** What the import screen shows: whose list, and the drafts waiting on it. */
export async function getImportScreen(
  kidId: MemberId | null,
): Promise<{ kid: Kid | null; drafts: Draft[] }> {
  const { list, kid } = await requireImportList(kidId);
  return { kid, drafts: await draftsOnList(await getDb(), list) };
}

/** How many imported wishes wait for review on the list an editor is looking at. */
export async function draftCount(list: EditableList): Promise<number> {
  return countDrafts(await getDb(), list);
}
