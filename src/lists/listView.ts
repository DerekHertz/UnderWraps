import "server-only";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import type { FamilyId, ItemId, MemberId } from "@/db/ids";
import { items, kidManagers, members, type MemberKind } from "@/db/schema";

// What a family member may see of each other's lists. Every list page and the family home render
// from these DTOs and nothing else. No claim data is read here: #9 adds claims to ListItem through
// claimsVisibleTo, which already returns nothing to the list's owner.

/** The person looking, as `getCurrentMember` found them. Never taken from the client. */
export type Viewer = { id: MemberId; familyId: FamilyId };

export type Person = { id: MemberId; displayName: string };

/** A family member as the family sees them. A kid lists the adults who manage their list. */
export type Member = Person & { kind: MemberKind; managers: Person[] };

export type ListItem = {
  id: ItemId;
  title: string;
  url: string;
  /** Whole cents, or null when the wish has no price. */
  priceCents: number | null;
  note: string | null;
};

/** One member's list, as someone in their family sees it. #9 adds each item's claim here. */
export type ListView = { owner: Member; items: ListItem[] };

/** A member card on the family home. */
export type MemberCard = Member & { itemCount: number };

/** The family home: the viewer's own card, then everyone else, oldest member first. */
export type FamilyHomeView = { me: MemberCard; others: MemberCard[] };

/**
 * `memberId`'s list as `viewer` may see it, or null when there is no such member in the viewer's
 * family (callers answer 404, so an outsider can't tell "not yours" from "doesn't exist").
 */
export async function getListView(
  db: Db,
  viewer: Viewer,
  memberId: MemberId,
): Promise<ListView | null> {
  const [owner] = await membersIn(db, viewer.familyId, memberId);
  if (!owner) return null;
  const rows = await db
    .select({
      id: items.id,
      title: items.title,
      url: items.url,
      priceCents: items.priceCents,
      note: items.note,
    })
    .from(items)
    .where(and(eq(items.ownerMemberId, owner.id), eq(items.familyId, viewer.familyId)))
    .orderBy(asc(items.createdAt), asc(items.id));
  return { owner, items: rows };
}

/** Everyone in the viewer's family with their item counts, the viewer's own card first. */
export async function getFamilyHomeView(db: Db, viewer: Viewer): Promise<FamilyHomeView> {
  const [everyone, counts] = await Promise.all([
    membersIn(db, viewer.familyId),
    db
      .select({ memberId: items.ownerMemberId, n: count() })
      .from(items)
      .where(eq(items.familyId, viewer.familyId))
      .groupBy(items.ownerMemberId),
  ]);
  const countOf = new Map(counts.map((c) => [c.memberId, c.n]));
  const cards = everyone.map((m) => ({ ...m, itemCount: countOf.get(m.id) ?? 0 }));
  const me = cards.find((c) => c.id === viewer.id);
  // The viewer came from getCurrentMember(familyId), so they are in this family.
  if (!me) throw new Error("Viewer is not a member of their own family");
  return { me, others: cards.filter((c) => c.id !== viewer.id) };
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
