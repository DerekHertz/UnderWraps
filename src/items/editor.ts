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

// Where every editor request starts: the signed-in member, from the session alone. Signed out goes
// to sign-in; signed in without a family, or not allowed to edit, is a 404.

export const MY_LIST_PATH = "/my-list";

/**
 * The signed-in adult, or a redirect to sign-in (back to `returnTo`) / a 404 when there is none.
 * Kids never sign in, so a signed-in member is an adult; the kind check makes that hold here too.
 */
export async function requireEditor(returnTo = MY_LIST_PATH): Promise<AdultMember> {
  if (!(await getCurrentUser())) redirect(signInRedirectPath(returnTo, ""));
  const me = await getMyMember();
  if (me?.kind !== "adult") notFound();
  return { id: me.id, familyId: me.familyId, kind: "adult" };
}

/** `memberId`'s list, if the editor may edit it (their own, or a kid's they manage); else a 404. */
export async function requireListOfMember(
  editor: AdultMember,
  memberId: MemberId,
): Promise<EditableList> {
  const list = await listOfMember(await getDb(), memberId);
  if (!list || !(await canEditList(await getDb(), editor, list))) notFound();
  return list;
}

/** The list `itemId` is on, if the editor may edit it; a 404 for unknown items and other lists. */
export async function requireListOfItem(
  editor: AdultMember,
  itemId: ItemId,
): Promise<EditableList> {
  const list = await listOfItem(await getDb(), itemId);
  if (!list || !(await canEditList(await getDb(), editor, list))) notFound();
  return list;
}

/**
 * What `/my-list` shows: the signed-in member's own wishes, read like every list view through
 * getListView, whose redaction step leaves no claim key on an owner's items (#9).
 */
export async function getMyListEditor(
  returnTo = MY_LIST_PATH,
): Promise<{ items: OwnerListView["items"] }> {
  const editor = await requireEditor(returnTo);
  const view = await getListView(await getDb(), editor, editor.id);
  if (view?.viewerIs !== "owner") notFound();
  return { items: view.items };
}

/**
 * Everything `/my-list` shows: getMyListEditor()'s wishes and how many drafts wait for approval,
 * read side by side once the editor is known.
 */
export async function getMyListPage(
  returnTo = MY_LIST_PATH,
): Promise<{ items: OwnerListView["items"]; draftsWaiting: number }> {
  const editor = await requireEditor(returnTo);
  const db = await getDb();
  const [view, draftsWaiting] = await timed("my-list", () =>
    Promise.all([
      getListView(db, editor, editor.id),
      requireListOfMember(editor, editor.id).then((list) => countDrafts(db, list)),
    ]),
  );
  if (view?.viewerIs !== "owner") notFound();
  return { items: view.items, draftsWaiting };
}

/**
 * What `/members/[memberId]/edit` shows: a kid's wishes, for the adult who manages them. Your own
 * id goes to `/my-list`; anyone else (another adult, someone else's kid, a stranger) is a 404.
 * `kidId` comes from `memberIdInput`, so it is in the stored lowercase spelling and compares equal.
 */
export async function getKidListEditor(
  kidId: MemberId,
): Promise<{ kid: Kid; items: EditorItem[]; draftsWaiting: number }> {
  const { kid, list } = await requireKidList(kidId, kidListPath(kidId), MY_LIST_PATH);
  const db = await getDb();
  return { kid, items: await itemsOnList(db, list), draftsWaiting: await countDrafts(db, list) };
}

/**
 * A kid's list and the kid, for the adult who manages them; signed out goes to sign-in (back to
 * `returnTo`), your own id goes to `ownPath`, anyone else's is a 404.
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
 * Decides a kid's editor and import screen (`/members/[memberId]/edit` and `/import`) for the
 * session, as memberPage() does for the member page: src/proxy.ts asks this before rendering
 * starts, since with Cache Components the page's shell (and a 200) goes out before any check
 * inside it, so a stale bookmark would otherwise get a 200. Only the adult who manages the kid may
 * open them; your own id goes to your own screen. The pages check again for themselves.
 */
export async function kidListPage(rawMemberId: string): Promise<KidListPage> {
  const kidId = memberIdInput.safeParse(rawMemberId);
  if (!kidId.success) return { to: "not-found" };
  const user = await getCurrentUser();
  if (!user) return { to: "sign-in" };
  const db = await getDb();
  // Side by side: who you are in your family, and the list asked for. The list is only looked at
  // once you are known.
  const [membership, list] = await Promise.all([
    membershipOf(user.id),
    listOfMember(db, kidId.data),
  ]);
  const me = membership?.member;
  if (me?.kind !== "adult") return { to: "not-found" };
  if (kidId.data === me.id) return { to: "own" };
  const editor: AdultMember = { id: me.id, familyId: me.familyId, kind: "adult" };
  if (!list || !(await canEditList(db, editor, list))) return { to: "not-found" };
  return { to: "kid" };
}
