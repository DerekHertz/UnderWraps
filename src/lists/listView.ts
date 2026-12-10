import "server-only";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { groupPeopleFor, redactForViewer, wrapClothsFor } from "@/claims/redaction";
import type { Db } from "@/db";
import { claimedCountsVisibleTo, claimsVisibleTo } from "@/db/claims";
import type { ClaimId, FamilyId, ItemId, MemberId, OffListGiftId } from "@/db/ids";
import { offListGiftsVisibleTo, type VisibleOffListGift } from "@/db/off-list-gifts";
import { items, kidManagers, members, type MemberKind } from "@/db/schema";
import type { GroupPerson } from "@/ui/claim";
import type { Cloth } from "@/ui/cloth/cloth";
import { LIST_ORDER } from "./order";

// The member page, the owner's own list and the family home's member cards render from these DTOs.
// getListView reads claims only through claimsVisibleTo, and redactForViewer decides what the
// viewer gets.

/** From the session; never taken from the client. */
export type Viewer = { id: MemberId; familyId: FamilyId };

export type Person = { id: MemberId; displayName: string };

export type Member = Person & { kind: MemberKind; managers: Person[] };

/** Never any claim data. */
export type ListItem = {
  id: ItemId;
  title: string;
  url: string | null;
  priceCents: number | null;
  note: string | null;
  imageUrl: string | null;
  priority: boolean;
};

/** `names` (organizer first) only for the people in the group gift; null for everyone else. */
export type ItemGroup = { open: boolean; count: number; imIn: boolean; names: string[] | null };

/**
 * Never the claimer's or a contributor's id. `id` is the claim's own, so claim actions act on this
 * claim and no later one.
 */
export type ItemClaim = {
  id: ClaimId;
  byMe: boolean;
  claimerName: string;
  bought: boolean;
  group: ItemGroup | null;
};

/** For anyone in the family but the wish's owner. */
export type ViewerListItem = ListItem & { claim: ItemClaim | null };

/** Items carry no claim key at all (absent, not null): no claim to render or serialize. */
export type OwnerListView = { viewerIs: "owner"; owner: Member; items: ListItem[] };

/** Every family member but the owner sees who is getting each wish, a kid's managers included. */
export type ViewerListView = { viewerIs: "family"; owner: Member; items: ViewerListItem[] };

export type ListView = OwnerListView | ViewerListView;

export type MemberCard = Member & { itemCount: number };

export type OtherMemberCard = MemberCard & { stillOpen: number };

/** Only `others` carry a claim-derived count; `me` has no field that could hold one. */
export type FamilyHomeView = { me: MemberCard; others: OtherMemberCard[] };

/**
 * Null when there is no such member in the viewer's family, so callers 404 without telling "not
 * yours" from "doesn't exist".
 */
export async function getListView(
  db: Db,
  viewer: Viewer,
  memberId: MemberId,
): Promise<ListView | null> {
  const list = await loadList(db, viewer, memberId);
  return list && redactForViewer(list, viewer);
}

/**
 * A gift someone already bought that isn't on the list (DER-90). Never the giver's id; `byMe` says
 * whether the viewer may edit or delete it.
 */
export type OffListGift = {
  id: OffListGiftId;
  title: string;
  note: string | null;
  url: string | null;
  giverName: string;
  byMe: boolean;
};

/**
 * `groupPeople` only for group gifts the viewer is in, never with ids. `offList` exists only here,
 * on a view the list's owner never gets.
 */
export type GiverListView = ViewerListView & {
  wrapCloths: Partial<Record<ItemId, Cloth>>;
  groupPeople: Partial<Record<ItemId, GroupPerson[]>>;
  offList: OffListGift[];
};

/** Null for no such member, and for the viewer's own list. */
export async function getGiverList(
  db: Db,
  viewer: Viewer,
  memberId: MemberId,
): Promise<GiverListView | null> {
  // offListGiftsVisibleTo is scoped to the viewer and never returns the recipient's own, so reading
  // it before the owner check leaks nothing.
  const [list, gifts] = await Promise.all([
    loadList(db, viewer, memberId),
    offListGiftsVisibleTo(db, viewer.id, memberId),
  ]);
  if (!list) return null;
  const view = redactForViewer(list, viewer);
  if (view.viewerIs === "owner") return null;
  return {
    ...view,
    wrapCloths: wrapClothsFor(list, viewer),
    groupPeople: groupPeopleFor(list, viewer),
    offList: gifts.map((gift) => offListAsSeenBy(gift, viewer)),
  };
}

function offListAsSeenBy(gift: VisibleOffListGift, viewer: Viewer): OffListGift {
  const { id, title, note, url, giverName, giverMemberId } = gift;
  return { id, title, note, url, giverName, byMe: giverMemberId === viewer.id };
}

async function loadList(db: Db, viewer: Viewer, memberId: MemberId) {
  // Each read is scoped to the viewer's family on its own (wishesOf by family id, claimsVisibleTo
  // through the viewer's membership), so starting them before the owner check leaks nothing.
  const [[owner], wishes, claims] = await Promise.all([
    membersIn(db, viewer.familyId, memberId),
    wishesOf(db, viewer.familyId, memberId),
    claimsVisibleTo(db, viewer.id, memberId),
  ]);
  if (!owner) return null;
  return { owner, items: wishes, claims };
}

function wishesOf(db: Db, familyId: FamilyId, ownerId: MemberId): Promise<ListItem[]> {
  return db
    .select({
      id: items.id,
      title: items.title,
      url: items.url,
      priceCents: items.priceCents,
      note: items.note,
      imageUrl: items.imageUrl,
      priority: items.priority,
    })
    .from(items)
    .where(and(eq(items.ownerMemberId, ownerId), eq(items.familyId, familyId)))
    .orderBy(...LIST_ORDER);
}

/** Null when the viewer left or was removed after the session resolved them. */
export async function getFamilyHomeView(db: Db, viewer: Viewer): Promise<FamilyHomeView | null> {
  const [everyone, counts, claimed] = await Promise.all([
    membersIn(db, viewer.familyId),
    db
      .select({ memberId: items.ownerMemberId, n: count() })
      .from(items)
      .where(eq(items.familyId, viewer.familyId))
      .groupBy(items.ownerMemberId),
    claimedCountsVisibleTo(db, viewer.id),
  ]);
  const countOf = new Map(counts.map((c) => [c.memberId, c.n]));
  const cards = everyone.map((m) => ({ ...m, itemCount: countOf.get(m.id) ?? 0 }));
  const me = cards.find((c) => c.id === viewer.id);
  if (!me) return null;
  const others = cards
    .filter((c) => c.id !== viewer.id)
    .map((c) => ({ ...c, stillOpen: Math.max(0, c.itemCount - (claimed.get(c.id) ?? 0)) }));
  return { me, others };
}

async function membersIn(db: Db, familyId: FamilyId, only?: MemberId): Promise<Member[]> {
  const rows = await db
    .select({ id: members.id, displayName: members.displayName, kind: members.kind })
    .from(members)
    .where(and(eq(members.familyId, familyId), only ? eq(members.id, only) : undefined))
    .orderBy(asc(members.createdAt), asc(members.id));
  const kidIds = rows.filter((m) => m.kind === "kid").map((m) => m.id);
  const managers = kidIds.length ? await managersOf(db, familyId, kidIds) : [];
  return rows.map((m) => ({
    ...m,
    managers: managers
      .filter((link) => link.kidId === m.id)
      .map(({ id, displayName }) => ({ id, displayName })),
  }));
}

function managersOf(db: Db, familyId: FamilyId, kidIds: MemberId[]) {
  const manager = alias(members, "manager");
  return db
    .select({
      kidId: kidManagers.kidMemberId,
      id: manager.id,
      displayName: manager.displayName,
    })
    .from(kidManagers)
    .innerJoin(manager, eq(manager.id, kidManagers.managerMemberId))
    .where(and(eq(kidManagers.familyId, familyId), inArray(kidManagers.kidMemberId, kidIds)))
    .orderBy(asc(manager.createdAt), asc(manager.id));
}
