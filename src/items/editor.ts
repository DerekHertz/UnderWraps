import "server-only";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser, type AdultMember } from "@/auth/current";
import { signInRedirectPath } from "@/auth/paths";
import { getDb } from "@/db";
import type { ItemId, MemberId } from "@/db/ids";
import { getMyMember, membershipOf } from "@/family/queries";
import { timed } from "@/perf/timing";
import { memberIdInput } from "@/kids/input";
import { kidListPath } from "@/kids/paths";
import { getListView, type OwnerListView } from "@/lists/listView";
import { managedKidById, type Kid } from "@/kids/store";
import { countDrafts } from "@/drafts/store";
import { canEditList, type EditableList } from "./can-edit-list";
import { itemsOnList, listOfItem, listOfMember, type EditorItem } from "./store";

export const MY_LIST_PATH = "/my-list";

/** Signed out redirects to sign-in (back to `returnTo`); no adult member is a 404. */
export async function requireEditor(returnTo = MY_LIST_PATH): Promise<AdultMember> {
  if (!(await getCurrentUser())) redirect(signInRedirectPath(returnTo, ""));
  const me = await getMyMember();
  if (me?.kind !== "adult") notFound();
  return { id: me.id, familyId: me.familyId, kind: "adult" };
}

/** A 404 unless the editor may edit `memberId`'s list. */
export async function requireListOfMember(
  editor: AdultMember,
  memberId: MemberId,
): Promise<EditableList> {
  const list = await listOfMember(await getDb(), memberId);
  if (!list || !(await canEditList(await getDb(), editor, list))) notFound();
  return list;
}

/** A 404 for unknown items and lists the editor may not edit. */
export async function requireListOfItem(
  editor: AdultMember,
  itemId: ItemId,
): Promise<EditableList> {
  const list = await listOfItem(await getDb(), itemId);
  if (!list || !(await canEditList(await getDb(), editor, list))) notFound();
  return list;
}

/** Read through getListView, whose redaction leaves no claim key on an owner's items. */
export async function getMyListEditor(
  returnTo = MY_LIST_PATH,
): Promise<{ items: OwnerListView["items"] }> {
  const editor = await requireEditor(returnTo);
  const view = await getListView(await getDb(), editor, editor.id);
  if (view?.viewerIs !== "owner") notFound();
  return { items: view.items };
}

export async function getMyListPage(
  returnTo = MY_LIST_PATH,
): Promise<{ memberId: MemberId; items: OwnerListView["items"]; draftsWaiting: number }> {
  const editor = await requireEditor(returnTo);
  const db = await getDb();
  const [view, draftsWaiting] = await timed("my-list", () =>
    Promise.all([
      getListView(db, editor, editor.id),
      requireListOfMember(editor, editor.id).then((list) => countDrafts(db, list)),
    ]),
  );
  if (view?.viewerIs !== "owner") notFound();
  return { memberId: editor.id, items: view.items, draftsWaiting };
}

/**
 * Your own id redirects to `/my-list`; anyone but a kid you manage is a 404. `kidId` comes from
 * `memberIdInput`, so it is in the stored lowercase spelling and compares equal.
 */
export async function getKidListEditor(
  kidId: MemberId,
): Promise<{ kid: Kid; items: EditorItem[]; draftsWaiting: number }> {
  const { kid, list } = await requireKidList(kidId, kidListPath(kidId), MY_LIST_PATH);
  const db = await getDb();
  return { kid, items: await itemsOnList(db, list), draftsWaiting: await countDrafts(db, list) };
}

/**
 * Signed out redirects to sign-in (back to `returnTo`), your own id to `ownPath`; anyone but a kid
 * you manage is a 404.
 */
export async function requireKidList(
  kidId: MemberId,
  returnTo: string,
  ownPath: string,
): Promise<{ editor: AdultMember; kid: Kid; list: EditableList }> {
  const editor = await requireEditor(returnTo);
  if (kidId === editor.id) redirect(ownPath);
  const list = await requireListOfMember(editor, kidId);
  const kid = await managedKidById(await getDb(), editor, kidId);
  if (!kid) notFound();
  return { editor, kid, list };
}

export type KidListPage = { to: "sign-in" } | { to: "not-found" } | { to: "own" } | { to: "kid" };

/**
 * For src/proxy.ts: with Cache Components the page's shell (and a 200) goes out before any check
 * inside it, so access is decided before rendering starts. The pages check again for themselves.
 */
export async function kidListPage(rawMemberId: string): Promise<KidListPage> {
  const kidId = memberIdInput.safeParse(rawMemberId);
  if (!kidId.success) return { to: "not-found" };
  const user = await getCurrentUser();
  if (!user) return { to: "sign-in" };
  // Your own membership first: without an adult one, the list asked for is never read.
  const me = (await membershipOf(user.id))?.member;
  if (me?.kind !== "adult") return { to: "not-found" };
  if (kidId.data === me.id) return { to: "own" };
  const db = await getDb();
  const list = await listOfMember(db, kidId.data);
  const editor: AdultMember = { id: me.id, familyId: me.familyId, kind: "adult" };
  if (!list || !(await canEditList(db, editor, list))) return { to: "not-found" };
  return { to: "kid" };
}
