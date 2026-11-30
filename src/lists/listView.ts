import "server-only";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { groupPeopleFor, redactForViewer, wrapClothsFor } from "@/claims/redaction";
import type { Db } from "@/db";
import { claimedCountsVisibleTo, claimsVisibleTo } from "@/db/claims";
import type { ClaimId, FamilyId, ItemId, MemberId } from "@/db/ids";
import { items, kidManagers, members, type MemberKind } from "@/db/schema";
import type { GroupPerson } from "@/ui/claim";
import type { Cloth } from "@/ui/cloth/cloth";
import { LIST_ORDER } from "./order";

// What a family member may see of each other's lists. Every list page, the owner's own list and the
// family home render from these DTOs and nothing else. getListView reads claims only through
// claimsVisibleTo and hands them to redactForViewer, the one step that decides what the viewer gets.

/** The person looking, as `getCurrentMember` found them. Never taken from the client. */
export type Viewer = { id: MemberId; familyId: FamilyId };

export type Person = { id: MemberId; displayName: string };

/** A family member as the family sees them. A kid lists the adults who manage their list. */
export type Member = Person & { kind: MemberKind; managers: Person[] };

/** A wish, as anyone may see it. Never any claim data: see ViewerListItem. */
export type ListItem = {
  id: ItemId;
  title: string;
  /** The product link, or null for a wish with none (#90). */
  url: string | null;
  /** Whole cents, or null when the wish has no price. */
  priceCents: number | null;
  note: string | null;
  /** A linked picture of the product, or null. */
  imageUrl: string | null;
  /** The owner flagged it as a top wish. Lists show these first. */
  priority: boolean;
};

/**
 * A group gift (#52): whether others may still chip in, how many people are in (the organizer
 * included) and whether the viewer is one of them. `names` (organizer first) only for the people in
 * it, who settle up between themselves; null for everyone else.
 */
export type ItemGroup = { open: boolean; count: number; imIn: boolean; names: string[] | null };

/**
 * Someone is getting this wish: whether it's the viewer (the organizer), who, whether it's bought
 * yet, and the group gift, if it is one. Never the claimer's or a contributor's id. `id` is the
 * claim's own, which the viewer's claim actions send back so they act on this claim and no later one.
 */
export type ItemClaim = {
  id: ClaimId;
  byMe: boolean;
  claimerName: string;
  bought: boolean;
  group: ItemGroup | null;
};

/** A wish with its claim (null: nobody has it yet), for anyone in the family but its owner. */
export type ViewerListItem = ListItem & { claim: ItemClaim | null };

/**
 * Your own list. The type has no claim field anywhere, and the items carry no claim key at all
 * (absent, not null), so an owner's page has nothing to render or serialize about claims.
 */
export type OwnerListView = { viewerIs: "owner"; owner: Member; items: ListItem[] };

/**
 * Someone else's list: every family member, including the adult who manages a kid's list, sees
 * who is getting each wish.
 */
export type ViewerListView = { viewerIs: "family"; owner: Member; items: ViewerListItem[] };

/** One member's list, as `viewer` may see it. Narrow on `viewerIs` before reading claims. */
export type ListView = OwnerListView | ViewerListView;

/** A member card on the family home. */
export type MemberCard = Member & { itemCount: number };

/** Someone else's card: also how many of their wishes nobody is getting yet. */
export type OtherMemberCard = MemberCard & { stillOpen: number };

/**
 * The family home: the viewer's own card, then everyone else, oldest member first. Only the others
 * carry a claim-derived count; the viewer's own card has no field that could hold one.
 */
export type FamilyHomeView = { me: MemberCard; others: OtherMemberCard[] };

/**
 * `memberId`'s list as `viewer` may see it, or null when there is no such member in the viewer's
 * family (callers answer 404, so an outsider can't tell "not yours" from "doesn't exist").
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
 * Someone else's list for their page: the redacted view, the cloth each claimed wish wears, and who
 * is in each group gift the viewer is in, with their cloths (never their ids).
 */
export type GiverListView = ViewerListView & {
  wrapCloths: Partial<Record<ItemId, Cloth>>;
  groupPeople: Partial<Record<ItemId, GroupPerson[]>>;
};

/**
 * `memberId`'s list as `getListView` gives it, plus whose cloth each claimed wish is tied in and who
 * is in the viewer's group gifts, from one read. Null for no such member, and for the viewer's own list, which has no wrapping to show.
 */
export async function getGiverList(
  db: Db,
  viewer: Viewer,
  memberId: MemberId,
): Promise<GiverListView | null> {
  const list = await loadList(db, viewer, memberId);
  if (!list) return null;
  const view = redactForViewer(list, viewer);
  if (view.viewerIs === "owner") return null;
  return {
    ...view,
    wrapCloths: wrapClothsFor(list, viewer),
    groupPeople: groupPeopleFor(list, viewer),
  };
}

async function loadList(db: Db, viewer: Viewer, memberId: MemberId) {
  // All three at once. Each is scoped to the viewer's family on its own (wishesOf by family id,
  // claimsVisibleTo through the viewer's membership), and nothing is returned unless the member is
  // in that family, so reading before that check never hands anything across families.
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

/**
 * Everyone in the viewer's family with their item counts, the viewer's own card first. Null when
 * the viewer is no longer among them: they left or were removed after the session resolved them.
 */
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

/** The family's members (or just `only`), oldest first, each kid with their managers. */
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
