import "server-only";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import { getCurrentUser, memberOfUser, type AdultMember } from "@/auth/current";
import { familyOfUser } from "@/family/store";
import { canEditList, type EditableList } from "@/items/can-edit-list";
import { requireEditor, requireKidList, requireListOfMember } from "@/items/editor";
import { listOfMember } from "@/items/store";
import { memberIdInput } from "@/kids/input";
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

export type KidImportPage =
  { to: "sign-in" } | { to: "not-found" } | { to: "own" } | { to: "import" };

/**
 * Decides `/members/[memberId]/import` for the session, as memberPage() does for the member page:
 * src/proxy.ts asks this before rendering starts, since with Cache Components the page's shell
 * (and a 200) goes out before any check inside it. Only the adult who manages the kid may open it;
 * your own id goes to your own import screen.
 */
export async function kidImportPage(rawMemberId: string): Promise<KidImportPage> {
  const kidId = memberIdInput.safeParse(rawMemberId);
  if (!kidId.success) return { to: "not-found" };
  const user = await getCurrentUser();
  if (!user) return { to: "sign-in" };
  const db = await getDb();
  const family = await familyOfUser(db, user.id);
  const me = family && (await memberOfUser(family.id, user.id));
  if (me?.kind !== "adult") return { to: "not-found" };
  if (kidId.data === me.id) return { to: "own" };
  const list = await listOfMember(db, kidId.data);
  const editor: AdultMember = { id: me.id, familyId: me.familyId, kind: "adult" };
  if (!list || !(await canEditList(db, editor, list))) return { to: "not-found" };
  return { to: "import" };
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
