/*
 * The /demo page's claims, kept in React state in the visitor's browser: pure functions over a plain
 * object, so the page and the tests share them. Nothing is saved; a reload starts over. The rules
 * follow the app's (src/claims): you can't claim your own wish or one someone else has, only the
 * claimer marks it bought or opens it to chip in, and a list's owner never sees any of it.
 */
import type { OwnerWish } from "@/ui/bundle/OwnerBundle";
import type { Claim, ClaimGroup, GroupPerson } from "@/ui/claim";
import { PEOPLE, WISHES, wishById, type DemoWish, type PersonId, type RecipientId } from "./family";

/** One claim: who has it, whether it's bought, and its chip-in (`with`: who else is in). */
export type DemoClaim = { by: PersonId; bought: boolean; chipIn: boolean; with: PersonId[] };

/** Claims by wish id. A wish with no entry is open. */
export type DemoState = { claims: Readonly<Record<string, DemoClaim>> };

/** Where the demo starts: a few claims by the rest of the sample family, and one of Pip's. */
export const INITIAL_STATE: DemoState = {
  claims: {
    "lighthouse-puzzle": { by: "bramble", bought: false, chipIn: false, with: [] },
    "porch-birdhouse": { by: "clementine", bought: false, chipIn: true, with: [] },
    "cocoa-mug": { by: "pip", bought: true, chipIn: false, with: [] },
    "cat-hammock": { by: "marigold", bought: false, chipIn: false, with: [] },
  },
};

function withClaim(state: DemoState, wishId: string, claim: DemoClaim | null): DemoState {
  const claims = { ...state.claims };
  if (claim) claims[wishId] = claim;
  else delete claims[wishId];
  return { claims };
}

/** `viewer` claims an open wish on someone else's list. Anything else leaves the state as it was. */
export function claimWish(state: DemoState, viewer: PersonId, wishId: string): DemoState {
  const wish = wishById(wishId);
  if (!wish || wish.owner === viewer || state.claims[wishId]) return state;
  return withClaim(state, wishId, { by: viewer, bought: false, chipIn: false, with: [] });
}

/** The claimer gives the wish up; anyone who chipped in goes with it. */
export function unclaimWish(state: DemoState, viewer: PersonId, wishId: string): DemoState {
  if (state.claims[wishId]?.by !== viewer) return state;
  return withClaim(state, wishId, null);
}

export function setBought(
  state: DemoState,
  viewer: PersonId,
  wishId: string,
  bought: boolean,
): DemoState {
  const claim = state.claims[wishId];
  if (claim?.by !== viewer) return state;
  return withClaim(state, wishId, { ...claim, bought });
}

/** The claimer opens their gift to chip-in, or closes it (whoever is in stays in). */
export function setChipIn(
  state: DemoState,
  viewer: PersonId,
  wishId: string,
  open: boolean,
): DemoState {
  const claim = state.claims[wishId];
  if (claim?.by !== viewer) return state;
  return withClaim(state, wishId, { ...claim, chipIn: open });
}

/** Join someone else's gift that is open to chip-in. */
export function chipIn(state: DemoState, viewer: PersonId, wishId: string): DemoState {
  const claim = state.claims[wishId];
  if (!claim?.chipIn || claim.by === viewer || claim.with.includes(viewer)) return state;
  if (wishById(wishId)?.owner === viewer) return state;
  return withClaim(state, wishId, { ...claim, with: [...claim.with, viewer] });
}

export function leaveChipIn(state: DemoState, viewer: PersonId, wishId: string): DemoState {
  const claim = state.claims[wishId];
  if (!claim?.with.includes(viewer)) return state;
  return withClaim(state, wishId, { ...claim, with: claim.with.filter((p) => p !== viewer) });
}

function inOn(claim: DemoClaim, viewer: PersonId): boolean {
  return claim.by === viewer || claim.with.includes(viewer);
}

function groupOf(claim: DemoClaim, viewer: PersonId): ClaimGroup | null {
  if (!claim.chipIn && claim.with.length === 0) return null;
  const imIn = inOn(claim, viewer);
  return {
    open: claim.chipIn,
    count: 1 + claim.with.length,
    imIn,
    // Only the people in a group gift are told who else is.
    names: imIn ? [claim.by, ...claim.with].map((p) => PEOPLE[p].name) : null,
  };
}

/** What a giver (anyone but the wish's owner) sees of its claim: the app's Claim shape. */
export function giverClaim(state: DemoState, viewer: PersonId, wishId: string): Claim {
  const claim = state.claims[wishId];
  if (!claim) return { status: "open" };
  const group = groupOf(claim, viewer);
  return claim.by === viewer
    ? { status: "mine", bought: claim.bought, group }
    : { status: "other", claimerName: PEOPLE[claim.by].name, bought: claim.bought, group };
}

/** Everyone in a group gift, organizer first, for a viewer who is one of them; otherwise null. */
export function groupPeople(
  state: DemoState,
  viewer: PersonId,
  wishId: string,
): GroupPerson[] | null {
  const claim = state.claims[wishId];
  if (!claim || !groupOf(claim, viewer)?.imIn) return null;
  return [claim.by, ...claim.with].map((p) => ({
    name: PEOPLE[p].name,
    cloth: PEOPLE[p].cloth,
    you: p === viewer,
  }));
}

/** Whose cloth a wish's wrapping wears: its claimer's (a group gift's organizer), if anyone's. */
export function claimerOf(state: DemoState, wishId: string): PersonId | null {
  return state.claims[wishId]?.by ?? null;
}

export function wishesOf(owner: RecipientId): DemoWish[] {
  return WISHES.filter((w) => w.owner === owner);
}

/**
 * A list as its owner sees it. It takes no claims at all, so there is nothing about who's getting
 * what that it could pass on: the same wishes whatever anyone has claimed.
 */
export function ownerWishes(owner: RecipientId): OwnerWish[] {
  return wishesOf(owner).map(({ id, title, priceCents, priority }) => ({
    id,
    title,
    priceCents,
    priority,
    imageUrl: null,
  }));
}

export type ShoppingRole = "solo" | "organizer" | "contributor";

export type DemoShoppingEntry = {
  wish: DemoWish;
  claimer: PersonId;
  role: ShoppingRole;
  bought: boolean;
  group: { open: boolean; organizerName: string; others: string[] } | null;
};

export type DemoShoppingPerson = { person: RecipientId; entries: DemoShoppingEntry[] };

export type DemoShoppingTotals = {
  claimed: number;
  recipients: number;
  bought: number;
  spentCents: number;
  group: number;
};

/**
 * `viewer`'s shopping list: every gift they claimed or chipped in on, by who it's for, with totals
 * counted as the app counts them (src/claims/totals.ts): group gifts are only counted, never spent.
 */
export function shoppingList(
  state: DemoState,
  viewer: PersonId,
): { people: DemoShoppingPerson[]; totals: DemoShoppingTotals } {
  const people: DemoShoppingPerson[] = [];
  for (const wish of WISHES) {
    const claim = state.claims[wish.id];
    if (!claim || !inOn(claim, viewer)) continue;
    const grouped = claim.chipIn || claim.with.length > 0;
    const role: ShoppingRole = claim.by !== viewer ? "contributor" : grouped ? "organizer" : "solo";
    const entry: DemoShoppingEntry = {
      wish,
      claimer: claim.by,
      role,
      bought: claim.bought,
      group: grouped
        ? {
            open: claim.chipIn,
            organizerName: PEOPLE[claim.by].name,
            // Who's in besides you and the organizer.
            others: claim.with.filter((p) => p !== viewer).map((p) => PEOPLE[p].name),
          }
        : null,
    };
    const forThem = people.find((p) => p.person === wish.owner);
    if (forThem) forThem.entries.push(entry);
    else people.push({ person: wish.owner, entries: [entry] });
  }
  const entries = people.flatMap((p) => p.entries);
  const solo = entries.filter((e) => e.role === "solo");
  const bought = solo.filter((e) => e.bought);
  return {
    people,
    totals: {
      claimed: solo.length,
      recipients: people.filter((p) => p.entries.some((e) => e.role === "solo")).length,
      bought: bought.length,
      spentCents: bought.reduce((sum, e) => sum + (e.wish.priceCents ?? 0), 0),
      group: entries.length - solo.length,
    },
  };
}
