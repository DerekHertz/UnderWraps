import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccount } from "@/account/queries";
import { claimItem } from "@/claims/actions";
import { getDb } from "@/db";
import type { FamilyId, ItemId, MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { claimRows } from "@/db/test-fixtures";
import {
  families,
  invites,
  items,
  kidManagers,
  lists,
  members,
  sessions,
  users,
} from "@/db/schema";
import { getMyListEditor } from "@/items/editor";
import { addKidAction, removeKidAction } from "@/kids/actions";
import { getKidsIManage } from "@/kids/queries";
import { getMemberList } from "@/lists/queries";
import {
  createFamily,
  joinFamily,
  leaveFamilyAction,
  removeMemberAction,
  type LeaveState,
  type RemoveMemberState,
} from "./actions";
import { getMyFamily } from "./queries";

// Leaving a family and removing members (#50), driven through the server actions and page reads
// the way a request runs them: only the session cookie is faked (as in ./family.test.ts), and every
// query goes to a fresh PGlite database. Races are in ./leave.postgres.test.ts.
vi.mock("@/db", async (importOriginal) => {
  const { createTestDb } = await import("@/db/pglite");
  const testDb = createTestDb();
  return { ...(await importOriginal<typeof import("@/db")>()), getDb: () => testDb };
});

let requestCookie = "";
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "localhost:3000", "x-forwarded-proto": "http", cookie: requestCookie }),
  cookies: async () => ({ set: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({ updateTag: () => {} }));

vi.stubEnv("AUTH_SECRET", "unit-test-only-not-a-secret");

let db: PgliteDb;
beforeAll(async () => {
  db = (await getDb()) as PgliteDb;
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(() => {
  requestCookie = "";
});

const IDLE_LEAVE: LeaveState = { status: "idle" };
const IDLE_REMOVE: RemoveMemberState = { status: "idle" };

type Adult = { userId: string; name: string; memberId: MemberId };

async function signInAs(who: { userId: string }) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: who.userId, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

type Outcome = { redirect: string } | { status: number } | { value: unknown };

async function outcome(run: Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await run };
  } catch (error) {
    if (isRedirectError(error)) return { redirect: getURLFromRedirectError(error) };
    if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
    throw error;
  }
}

async function newUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test` })
    .returning();
  return { userId: user.id, name };
}

async function memberIdOf(userId: string): Promise<MemberId> {
  const [member] = await db
    .select({ id: members.id })
    .from(members)
    .where(eq(members.userId, userId));
  return member.id;
}

/** `founder` creates the Whitfield family and the rest join through its link, in that order. */
async function family(founder: string, ...joiners: string[]) {
  const first = await newUser(founder);
  await signInAs(first);
  await createFamily({}, form({ name: "Whitfield" })).catch(() => {});
  const familyId = (await getMyFamily())!.id;
  const adults: Adult[] = [{ ...first, memberId: await memberIdOf(first.userId) }];
  for (const name of joiners) {
    const user = await newUser(name);
    await rejoin(user, familyId);
    adults.push({ ...user, memberId: await memberIdOf(user.userId) });
  }
  return { familyId, adults };
}

/** Joins through the family's current invite link, as anyone with the link can. */
async function rejoin(who: { userId: string }, familyId: FamilyId) {
  const [link] = await db
    .select({ token: invites.token })
    .from(invites)
    .where(and(eq(invites.familyId, familyId), sql`${invites.revokedAt} is null`));
  await signInAs(who);
  expect(await outcome(joinFamily(form({ token: link.token })))).toEqual({ redirect: "/" });
}

/** A wish on `ownerId`'s list, written straight to the database. */
async function wish(ownerId: MemberId, title: string): Promise<ItemId> {
  const [list] = await db.select().from(lists).where(eq(lists.memberId, ownerId));
  const [item] = await db
    .insert(items)
    .values({
      listId: list.id,
      ownerMemberId: ownerId,
      familyId: list.familyId,
      title,
      url: "https://shop.example.test/thing",
    })
    .returning({ id: items.id });
  return item.id;
}

/** Signs in as `who` and claims `itemId` through the claim action. */
async function claimAs(who: Adult, itemId: ItemId) {
  await signInAs(who);
  expect(await claimItem(itemId)).toEqual({ ok: true });
}

/** `manager` adds kids through the kids screen; returns their member ids, in order. */
async function kidsOf(manager: Adult, ...names: string[]): Promise<MemberId[]> {
  await signInAs(manager);
  for (const name of names) await addKidAction({ status: "idle" }, form({ name }));
  return (await getKidsIManage()).map((kid) => kid.id);
}

/** The signed-in adult submits the leave sheet rendered for `memberId`, name typed or not. */
function leave(memberId: string, confirmName?: string) {
  const fields: Record<string, string> = { memberId };
  if (confirmName !== undefined) fields.confirmName = confirmName;
  return outcome(leaveFamilyAction(IDLE_LEAVE, form(fields)));
}

async function leaveAs(who: Adult, confirmName?: string) {
  await signInAs(who);
  return leave(who.memberId, confirmName);
}

async function removeAs(actor: Adult, memberId: string) {
  await signInAs(actor);
  return outcome(removeMemberAction(IDLE_REMOVE, form({ memberId })));
}

async function memberRow(id: MemberId) {
  const [row] = await db.select().from(members).where(eq(members.id, id));
  return row ?? null;
}

async function creatorOf(familyId: FamilyId) {
  const [row] = await db
    .select({ creator: families.createdByMemberId })
    .from(families)
    .where(eq(families.id, familyId));
  return row?.creator ?? null;
}

/** Row counts for everything that belongs to `familyId`. */
async function rowsIn(familyId: FamilyId) {
  const n = async (table: typeof members | typeof lists | typeof items) => {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(table)
      .where(eq(table.familyId, familyId));
    return row.n;
  };
  const [inviteRows] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(invites)
    .where(eq(invites.familyId, familyId));
  const [kidLinks] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(kidManagers)
    .where(eq(kidManagers.familyId, familyId));
  const [familyRows] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(families)
    .where(eq(families.id, familyId));
  return {
    families: familyRows.n,
    members: await n(members),
    lists: await n(lists),
    items: await n(items),
    claims: (await claimRows(db, { familyId })).length,
    invites: inviteRows.n,
    kidManagers: kidLinks.n,
  };
}

async function claimOn(itemId: ItemId) {
  const [row] = await claimRows(db, { itemId });
  return row?.claimerMemberId ?? null;
}

describe("leaving a family", () => {
  it("deletes your member row, list and wishes with their claims, and frees what you claimed", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann, ben] = adults;
    const annSocks = await wish(ann.memberId, "Socks");
    const benBook = await wish(ben.memberId, "Book");
    await claimAs(ann, benBook);
    await claimAs(ben, annSocks);

    expect(await leaveAs(ben)).toEqual({ redirect: "/" });

    expect(await memberRow(ben.memberId)).toBeNull();
    expect(await db.select().from(lists).where(eq(lists.memberId, ben.memberId))).toEqual([]);
    expect(await db.select().from(items).where(eq(items.id, benBook))).toEqual([]);
    expect(await claimOn(benBook)).toBeNull();
    // Ann's socks are still on her list, and open again.
    expect(await db.select({ id: items.id }).from(items).where(eq(items.id, annSocks))).toEqual([
      { id: annSocks },
    ]);
    expect(await claimOn(annSocks)).toBeNull();
    expect(await getMyFamily()).toBeNull();
    expect(await getAccount()).toMatchObject({ family: null });
    // Ann's family carries on without Ben.
    expect(await rowsIn(familyId)).toMatchObject({ families: 1, members: 1, items: 1, claims: 0 });
  });

  it("is refused while you're the only manager of a kid, and names the kids", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann, ben] = adults;
    const [leo, zoe] = await kidsOf(ben, "Leo", "Zoe");
    const before = await rowsIn(familyId);

    expect(await getAccount()).toMatchObject({
      family: {
        leave: {
          lastAdult: false,
          blockedBy: [
            { id: leo, displayName: "Leo" },
            { id: zoe, displayName: "Zoe" },
          ],
        },
      },
    });
    expect(await leaveAs(ben)).toEqual({
      value: {
        status: "blocked",
        kids: [
          { id: leo, displayName: "Leo" },
          { id: zoe, displayName: "Zoe" },
        ],
      },
    });
    expect(await rowsIn(familyId)).toEqual(before);

    // Removing a kid takes them off the list; the other still blocks.
    await removeKidAction(form({ kidId: leo }));
    expect(await leaveAs(ben)).toEqual({
      value: { status: "blocked", kids: [{ id: zoe, displayName: "Zoe" }] },
    });

    // Once another adult manages Zoe too, Ben may go, and Zoe stays with Ann.
    await db
      .insert(kidManagers)
      .values({ familyId, kidMemberId: zoe, managerMemberId: ann.memberId });
    expect(await leaveAs(ben)).toEqual({ redirect: "/" });
    expect(await memberRow(zoe)).toMatchObject({ kind: "kid", displayName: "Zoe" });
    expect(await db.select().from(kidManagers).where(eq(kidManagers.kidMemberId, zoe))).toEqual([
      expect.objectContaining({ managerMemberId: ann.memberId }),
    ]);
  });

  it("as the last adult deletes the whole family, and only once its name is typed", async () => {
    const { familyId, adults } = await family("Ann");
    const [ann] = adults;
    const [maya] = await kidsOf(ann, "Maya");
    await wish(ann.memberId, "Socks");
    const mayaKite = await wish(maya, "Kite");
    // A parent may claim on their kid's list.
    await claimAs(ann, mayaKite);
    const before = await rowsIn(familyId);
    expect(before).toEqual({
      families: 1,
      members: 2,
      lists: 2,
      items: 2,
      claims: 1,
      invites: 1,
      kidManagers: 1,
    });

    expect(await getAccount()).toMatchObject({
      family: { leave: { lastAdult: true, blockedBy: [] } },
    });
    // No name yet: the sheet asks for it, and nothing is deleted.
    expect(await leave(ann.memberId)).toEqual({
      value: { status: "confirm", familyName: "Whitfield", typed: "", mismatch: false },
    });
    // The wrong name is refused.
    for (const typed of ["Whitfeld", "Whitfield family", "Castillo"]) {
      expect(await leave(ann.memberId, typed), typed).toEqual({
        value: { status: "confirm", familyName: "Whitfield", typed, mismatch: true },
      });
    }
    expect(await rowsIn(familyId)).toEqual(before);

    // The name, however it's capitalized or spaced at the ends, deletes everything.
    expect(await leave(ann.memberId, "  whitfield ")).toEqual({ redirect: "/" });
    expect(await rowsIn(familyId)).toEqual({
      families: 0,
      members: 0,
      lists: 0,
      items: 0,
      claims: 0,
      invites: 0,
      kidManagers: 0,
    });
    expect(await getMyFamily()).toBeNull();
  });

  it("as the last adult, when someone joined before the name was typed, leaves and says the family stays", async () => {
    const { familyId, adults } = await family("Ann");
    const [ann] = adults;
    expect(await getAccount()).toMatchObject({ family: { leave: { lastAdult: true } } });
    // Ann's sheet asks for the family's name; Ben joins before she sends it.
    const ben = await newUser("Ben");
    await rejoin(ben, familyId);

    expect(await leaveAs(ann, "Whitfield")).toEqual({ value: { status: "left_family_kept" } });
    expect(await memberRow(ann.memberId)).toBeNull();
    expect(await rowsIn(familyId)).toMatchObject({ families: 1, members: 1 });
    expect(await creatorOf(familyId)).toBe(await memberIdOf(ben.userId));
  });

  it("hands creatorship to the longest-standing adult when the creator leaves", async () => {
    const { familyId, adults } = await family("Ann", "Ben", "Cleo");
    const [ann, ben, cleo] = adults;
    expect(await creatorOf(familyId)).toBe(ann.memberId);

    expect(await leaveAs(ann)).toEqual({ redirect: "/" });

    expect(await creatorOf(familyId)).toBe(ben.memberId);
    // Ben may now remove people; Cleo still may not.
    await signInAs(cleo);
    expect(await getMemberList(ben.memberId)).toMatchObject({ removal: null });
    expect(await removeAs(cleo, ben.memberId)).toEqual({ status: 404 });
    await signInAs(ben);
    expect(await getMemberList(cleo.memberId)).toMatchObject({ removal: { blockedBy: [] } });
    expect(await removeAs(ben, cleo.memberId)).toEqual({ redirect: "/" });
    expect(await memberRow(cleo.memberId)).toBeNull();
  });

  it("is a 404 for someone else's membership, and for a malformed id", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const outsiders = await family("Cal");
    const [cal] = outsiders.adults;
    const before = await rowsIn(familyId);

    await signInAs(cal);
    expect(await leave(adults[1].memberId)).toEqual({ status: 404 });
    await signInAs(adults[0]);
    expect(await leave(adults[1].memberId)).toEqual({ status: 404 });
    expect(await leave("not-a-uuid")).toEqual({ status: 404 });
    expect(await rowsIn(familyId)).toEqual(before);
    expect(await rowsIn(outsiders.familyId)).toMatchObject({ members: 1 });
  });

  it("lets you come back through a current invite link, and you still never see your claims", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann, ben] = adults;
    await wish(ben.memberId, "Old wish");
    expect(await leaveAs(ben)).toEqual({ redirect: "/" });

    const benAgain = { ...ben, memberId: ben.memberId };
    await rejoin(benAgain, familyId);
    benAgain.memberId = await memberIdOf(ben.userId);
    expect(benAgain.memberId).not.toBe(ben.memberId);
    // A fresh, empty list: nothing came back with them.
    expect((await getMyListEditor()).items).toEqual([]);

    const scarf = await wish(benAgain.memberId, "Scarf");
    await claimAs(ann, scarf);
    await signInAs(benAgain);
    const mine = await getMyListEditor();
    expect(mine.items).toEqual([expect.objectContaining({ id: scarf, title: "Scarf" })]);
    expect(mine.items[0]).not.toHaveProperty("claim");
    expect(JSON.stringify(mine)).not.toMatch(/claim|Ann/);
    // Ann still sees it as hers to get.
    await signInAs(ann);
    expect(await getMemberList(benAgain.memberId)).toMatchObject({
      list: { items: [{ id: scarf, claim: { byMe: true } }] },
    });
  });
});

describe("a confirm sheet left open while the membership changed", () => {
  it("leave: a sheet from before you were removed and rejoined is a 404 and deletes nothing", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann, ben] = adults;
    // Ben opens his leave sheet; it was rendered for this membership.
    const sheet = { memberId: ben.memberId };

    expect(await removeAs(ann, ben.memberId)).toEqual({ redirect: "/" });
    await rejoin(ben, familyId);
    const benNow = await memberIdOf(ben.userId);
    const scarf = await wish(benNow, "Scarf");

    await signInAs(ben);
    expect(await outcome(leaveFamilyAction(IDLE_LEAVE, form(sheet)))).toEqual({ status: 404 });
    expect(await memberRow(benNow)).not.toBeNull();
    expect(await db.select({ id: items.id }).from(items).where(eq(items.id, scarf))).toEqual([
      { id: scarf },
    ]);
  });

  it("remove: a sheet for someone who has since left and rejoined is a 404", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann, ben] = adults;
    // Ann opens the remove sheet on Ben's page.
    const sheet = { memberId: ben.memberId };

    expect(await leaveAs(ben)).toEqual({ redirect: "/" });
    await rejoin(ben, familyId);
    const benNow = await memberIdOf(ben.userId);
    const scarf = await wish(benNow, "Scarf");

    await signInAs(ann);
    expect(await outcome(removeMemberAction(IDLE_REMOVE, form(sheet)))).toEqual({ status: 404 });
    expect(await memberRow(benNow)).not.toBeNull();
    expect(await db.select({ id: items.id }).from(items).where(eq(items.id, scarf))).toEqual([
      { id: scarf },
    ]);
  });
});

describe("a family created by pre-#50 code during the rollout (no creator recorded)", () => {
  it("still lets its longest-standing adult remove members, and records them as creator", async () => {
    const { familyId, adults } = await family("Ann", "Ben", "Cleo");
    const [ann, ben, cleo] = adults;
    // The old create transaction never set the creator.
    await db.update(families).set({ createdByMemberId: null }).where(eq(families.id, familyId));

    await signInAs(ben);
    expect(await getMemberList(cleo.memberId)).toMatchObject({ removal: null });
    expect(await removeAs(ben, cleo.memberId)).toEqual({ status: 404 });

    await signInAs(ann);
    expect(await getMemberList(cleo.memberId)).toMatchObject({ removal: { blockedBy: [] } });
    expect(await removeAs(ann, cleo.memberId)).toEqual({ redirect: "/" });
    expect(await memberRow(cleo.memberId)).toBeNull();
    expect(await creatorOf(familyId)).toBe(ann.memberId);
    expect(await memberRow(ben.memberId)).not.toBeNull();
  });
});

describe("removing a member", () => {
  it("is for the family's creator only; anyone else gets a 404 and nothing changes", async () => {
    const { familyId, adults } = await family("Ann", "Ben", "Cleo");
    const [ann, ben, cleo] = adults;
    const before = await rowsIn(familyId);

    await signInAs(ben);
    expect(await getMemberList(cleo.memberId)).toMatchObject({ removal: null });
    expect(await removeAs(ben, cleo.memberId)).toEqual({ status: 404 });
    expect(await removeAs(ben, ann.memberId)).toEqual({ status: 404 });
    expect(await rowsIn(familyId)).toEqual(before);

    await signInAs(ann);
    expect(await getMemberList(ben.memberId)).toMatchObject({ removal: { blockedBy: [] } });
  });

  it("is a 404 for yourself, a kid, another family's adult and anything that isn't an id", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann] = adults;
    const [maya] = await kidsOf(ann, "Maya");
    const outsider = (await family("Cal")).adults[0];
    const before = await rowsIn(familyId);

    for (const id of [ann.memberId, maya, outsider.memberId, randomUUID(), "nope", ""]) {
      expect(await removeAs(ann, id), id).toEqual({ status: 404 });
    }
    expect(await rowsIn(familyId)).toEqual(before);
    expect(await memberRow(outsider.memberId)).not.toBeNull();
    // A kid's page offers no Remove either.
    await signInAs(ann);
    expect(await getMemberList(maya)).toMatchObject({ removal: null });
  });

  it("removes the adult with their list and wishes, and frees what they claimed", async () => {
    const { familyId, adults } = await family("Ann", "Ben", "Cleo");
    const [ann, ben, cleo] = adults;
    const benBook = await wish(ben.memberId, "Book");
    const cleoMug = await wish(cleo.memberId, "Mug");
    await claimAs(cleo, benBook);
    await claimAs(ben, cleoMug);

    expect(await removeAs(ann, ben.memberId.toUpperCase())).toEqual({ redirect: "/" });

    expect(await memberRow(ben.memberId)).toBeNull();
    expect(await db.select().from(items).where(eq(items.id, benBook))).toEqual([]);
    expect(await claimOn(cleoMug)).toBeNull();
    expect(await rowsIn(familyId)).toMatchObject({ members: 2, items: 1, claims: 0 });
    // Ben now has no family; the link brings him back like anyone else.
    await signInAs(ben);
    expect(await getMyFamily()).toBeNull();
    await rejoin(ben, familyId);
    expect(await getMyFamily()).toMatchObject({ id: familyId });
  });

  it("is refused while the adult is the only manager of a kid, naming the kids", async () => {
    const { familyId, adults } = await family("Ann", "Ben");
    const [ann, ben] = adults;
    const [leo] = await kidsOf(ben, "Leo");
    const before = await rowsIn(familyId);

    await signInAs(ann);
    expect(await getMemberList(ben.memberId)).toMatchObject({
      removal: { blockedBy: [{ id: leo, displayName: "Leo" }] },
    });
    expect(await removeAs(ann, ben.memberId)).toEqual({
      value: { status: "blocked", kids: [{ id: leo, displayName: "Leo" }] },
    });
    expect(await rowsIn(familyId)).toEqual(before);
  });
});
