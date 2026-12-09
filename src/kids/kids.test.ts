import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { items, kidManagers, lists, members, sessions, users } from "@/db/schema";
import { claim } from "@/db/test-fixtures";
import { createFamily, joinFamily } from "@/family/actions";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { removeItem, saveItem } from "@/items/actions";
import type { AdultMember } from "@/auth/current";
import { canEditList } from "@/items/can-edit-list";
import {
  getKidListEditor,
  getMyListEditor,
  requireListOfItem,
  requireListOfMember,
} from "@/items/editor";
import { listOfMember } from "@/items/store";
import { addKidAction, removeKidAction, renameKidAction } from "./actions";
import { memberIdInput } from "./input";
import { getKidsIManage } from "./queries";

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

type Adult = { userId: string; member: AdultMember };

async function signInAs(userId: string) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId, expires: new Date(Date.now() + 60_000) });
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
  await signInAs(user.id);
  return user.id;
}

async function memberOf(userId: string): Promise<AdultMember> {
  const [member] = await db
    .select({ id: members.id, familyId: members.familyId })
    .from(members)
    .where(eq(members.userId, userId));
  return { ...member, kind: "adult" };
}

async function founder(name: string): Promise<Adult & { token: string }> {
  const userId = await newUser(name);
  await createFamily({}, form({ name: `${name}'s family` })).catch(() => {});
  const { token } = await getInviteSettings((await getMyFamily())!.id);
  return { userId, member: await memberOf(userId), token: token! };
}

async function joiner(name: string, token: string): Promise<Adult> {
  const userId = await newUser(name);
  await joinFamily(form({ token })).catch(() => {});
  return { userId, member: await memberOf(userId) };
}

async function addKidNamed(name: string): Promise<MemberId> {
  expect(await addKidAction({ status: "idle" }, form({ name }))).toEqual({ status: "saved" });
  const kids = await getKidsIManage();
  return kids[kids.length - 1].id;
}

async function memberRow(id: MemberId) {
  const [row] = await db.select().from(members).where(eq(members.id, id));
  return row ?? null;
}

const WISH = {
  title: "LEGO Botanicals tiny plants",
  url: "lego.com/en-us/product/10329",
  price: "49.99",
  note: "",
};

describe("kid profiles", () => {
  it("adult can create a kid profile in their family", async () => {
    const ann = await founder("Ann");
    expect(await getKidsIManage()).toEqual([]);

    expect(await addKidAction({ status: "idle" }, form({ name: "  Robin  " }))).toEqual({
      status: "saved",
    });
    const [robin] = await getKidsIManage();
    expect(robin).toEqual({ id: robin.id, displayName: "Robin", itemCount: 0 });
    expect(await memberRow(robin.id)).toMatchObject({
      familyId: ann.member.familyId,
      kind: "kid",
      displayName: "Robin",
    });
    expect(await listOfMember(db, robin.id)).toMatchObject({
      memberId: robin.id,
      familyId: ann.member.familyId,
    });

    for (const name of ["   ", "x".repeat(81)]) {
      expect(await addKidAction({ status: "idle" }, form({ name }))).toMatchObject({
        status: "invalid",
        name,
      });
    }
    expect((await getKidsIManage()).map((k) => k.displayName)).toEqual(["Robin"]);

    requestCookie = "";
    expect(await outcome(addKidAction({ status: "idle" }, form({ name: "Sam" })))).toEqual({
      redirect: "/sign-in?callbackUrl=%2Fkids",
    });
    const kidsInFamily = and(eq(members.kind, "kid"), eq(members.familyId, ann.member.familyId));
    expect(await db.select().from(members).where(kidsInFamily)).toHaveLength(1);
  });

  it("kid profile has managerId and no userId", async () => {
    const ann = await founder("Ann");
    const ben = await joiner("Ben", ann.token);
    await signInAs(ann.userId);
    expect(
      await addKidAction(
        { status: "idle" },
        form({ name: "Robin", userId: ann.userId, managerMemberId: ben.member.id }),
      ),
    ).toEqual({ status: "saved" });
    const [robin] = await getKidsIManage();

    expect((await memberRow(robin.id))?.userId).toBeNull();
    const links = await db
      .select({ manager: kidManagers.managerMemberId, family: kidManagers.familyId })
      .from(kidManagers)
      .where(eq(kidManagers.kidMemberId, robin.id));
    expect(links).toEqual([{ manager: ann.member.id, family: ann.member.familyId }]);

    await signInAs(ben.userId);
    expect(await getKidsIManage()).toEqual([]);
  });

  it("canEditList: manager can edit kid list", async () => {
    const ann = await founder("Ann");
    const robinId = await addKidNamed("Robin");
    const robinsList = (await listOfMember(db, robinId))!;
    expect(await canEditList(db, ann.member, robinsList)).toBe(true);

    expect(await saveItem({ status: "idle" }, form({ ...WISH, kidId: robinId }))).toEqual({
      status: "saved",
    });
    const { kid, items: wishes } = await getKidListEditor(robinId);
    expect(kid).toEqual({ id: robinId, displayName: "Robin" });
    expect(wishes).toEqual([
      {
        id: wishes[0].id,
        title: "LEGO Botanicals tiny plants",
        url: "https://lego.com/en-us/product/10329",
        priceCents: 4999,
        note: null,
        imageUrl: null,
        priority: false,
      },
    ]);
    expect((await getMyListEditor()).items).toEqual([]);
    expect((await getKidsIManage())[0].itemCount).toBe(1);

    const edit = form({ ...WISH, itemId: wishes[0].id, title: "LEGO Orchid", priority: "on" });
    expect(await saveItem({ status: "idle" }, edit)).toEqual({ status: "saved" });
    expect((await getKidListEditor(robinId)).items.map((i) => [i.title, i.priority])).toEqual([
      ["LEGO Orchid", true],
    ]);
    expect(await outcome(removeItem(form({ itemId: wishes[0].id })))).toEqual({ value: undefined });
    expect((await getKidListEditor(robinId)).items).toEqual([]);

    expect(await outcome(getKidListEditor(ann.member.id))).toEqual({ redirect: "/my-list" });
  });

  it("an id from the URL is the same id in any letter case", async () => {
    const ann = await founder("Ann");
    const robinId = await addKidNamed("Robin");

    const annUpper = memberIdInput.parse(ann.member.id.toUpperCase());
    expect.soft(annUpper).toBe(ann.member.id);
    expect.soft(await outcome(getKidListEditor(annUpper))).toEqual({ redirect: "/my-list" });

    const robinUpper = memberIdInput.parse(robinId.toUpperCase());
    expect((await getKidListEditor(robinUpper)).kid).toEqual({ id: robinId, displayName: "Robin" });
  });

  it("canEditList: a kid cannot edit their own list", async () => {
    const ann = await founder("Ann");
    const robinId = await addKidNamed("Robin");
    await saveItem({ status: "idle" }, form({ ...WISH, kidId: robinId }));
    const robinsList = (await listOfMember(db, robinId))!;
    const [robinsWish] = (await getKidListEditor(robinId)).items;

    const robin = (await memberRow(robinId))!;
    // @ts-expect-error a kid is not an adult member
    expect.soft(await canEditList(db, robin, robinsList)).toBe(false);
    const disguised: AdultMember = { id: robinId, familyId: ann.member.familyId, kind: "adult" };
    expect.soft(await canEditList(db, disguised, robinsList)).toBe(false);

    const lookups = {
      add: (actor: AdultMember) => requireListOfMember(actor, robinId),
      edit: (actor: AdultMember) => requireListOfItem(actor, robinsWish.id),
      delete: (actor: AdultMember) => requireListOfItem(actor, robinsWish.id),
    };
    for (const [action, lookup] of Object.entries(lookups)) {
      for (const actor of [robin as unknown as AdultMember, disguised]) {
        expect.soft(await outcome(lookup(actor)), action).toEqual({ status: 404 });
      }
      expect(await outcome(lookup(ann.member)), action).toMatchObject({
        value: { id: robinsList.id },
      });
    }
  });

  it("canEditList: other adult cannot edit kid list", async () => {
    const ann = await founder("Ann");
    const robinId = await addKidNamed("Robin");
    await saveItem({ status: "idle" }, form({ ...WISH, kidId: robinId }));
    const robinsList = (await listOfMember(db, robinId))!;
    const [robinsWish] = (await getKidListEditor(robinId)).items;

    const ben = await joiner("Ben", ann.token);
    const zoe = await founder("Zoe");
    for (const intruder of [ben, zoe]) {
      expect(await canEditList(db, intruder.member, robinsList)).toBe(false);
      await signInAs(intruder.userId);
      const add = form({ ...WISH, title: "Not from Ann", kidId: robinId });
      expect(await outcome(saveItem({ status: "idle" }, add))).toEqual({ status: 404 });
      const edit = form({ ...WISH, itemId: robinsWish.id, title: "Mine now" });
      expect(await outcome(saveItem({ status: "idle" }, edit))).toEqual({ status: 404 });
      const flag = form({ ...WISH, itemId: robinsWish.id, priority: "on" });
      expect(await outcome(saveItem({ status: "idle" }, flag))).toEqual({ status: 404 });
      expect(await outcome(removeItem(form({ itemId: robinsWish.id })))).toEqual({ status: 404 });
      expect(await outcome(getKidListEditor(robinId))).toEqual({ status: 404 });
      const rename = form({ kidId: robinId, name: "Bobby" });
      expect(await outcome(renameKidAction({ status: "idle" }, rename))).toEqual({ status: 404 });
      expect(await outcome(removeKidAction(form({ kidId: robinId })))).toEqual({ status: 404 });
    }

    await signInAs(ann.userId);
    const sneaky = form({ ...WISH, title: "For Ben", kidId: ben.member.id });
    expect(await outcome(saveItem({ status: "idle" }, sneaky))).toEqual({ status: 404 });
    expect(await outcome(getKidListEditor(ben.member.id))).toEqual({ status: 404 });
    for (const kidId of ["not-a-uuid", randomUUID()]) {
      expect(await outcome(saveItem({ status: "idle" }, form({ ...WISH, kidId })))).toEqual({
        status: 404,
      });
    }

    const familyItems = eq(items.familyId, ann.member.familyId);
    expect(await db.select({ title: items.title }).from(items).where(familyItems)).toEqual([
      { title: "LEGO Botanicals tiny plants" },
    ]);
    expect((await memberRow(robinId))?.displayName).toBe("Robin");

    const rename = form({ kidId: robinId, name: " Robin J. " });
    expect(await renameKidAction({ status: "idle" }, rename)).toEqual({ status: "saved" });
    expect((await memberRow(robinId))?.displayName).toBe("Robin J.");
  });

  it("removing a kid deletes their list and items", async () => {
    const ann = await founder("Ann");
    await saveItem({ status: "idle" }, form({ ...WISH, title: "Ann's own wish" }));
    const robinId = await addKidNamed("Robin");
    const samId = await addKidNamed("Sam");
    for (const title of ["Scooter", "Paint set"]) {
      await saveItem({ status: "idle" }, form({ ...WISH, title, kidId: robinId }));
    }
    await saveItem({ status: "idle" }, form({ ...WISH, title: "Kite", kidId: samId }));
    const robinsList = (await listOfMember(db, robinId))!;

    const ben = await joiner("Ben", ann.token);
    const [scooter] = await db.select().from(items).where(eq(items.listId, robinsList.id));
    const robin = { id: robinId, familyId: robinsList.familyId, listId: robinsList.id };
    await claim(db, scooter.id, robin, ben.member.id);
    await signInAs(ann.userId);

    const everyone = await db.select({ id: members.id }).from(members);
    for (const kidId of [ben.member.id, ann.member.id, randomUUID(), "nope"]) {
      expect(await outcome(removeKidAction(form({ kidId })))).toEqual({ status: 404 });
    }
    expect(await db.select({ id: members.id }).from(members)).toEqual(everyone);

    expect(await outcome(removeKidAction(form({ kidId: robinId })))).toEqual({ value: undefined });

    expect(await memberRow(robinId)).toBeNull();
    expect(await db.select().from(lists).where(eq(lists.memberId, robinId))).toEqual([]);
    expect(await db.select().from(items).where(eq(items.ownerMemberId, robinId))).toEqual([]);
    expect(await db.select().from(items).where(eq(items.listId, robinsList.id))).toEqual([]);
    expect(await db.select().from(kidManagers).where(eq(kidManagers.kidMemberId, robinId))).toEqual(
      [],
    );
    const claims = await db.execute(
      sql`select count(*)::int as n from claims where owner_member_id = ${robinId}`,
    );
    expect(claims.rows).toEqual([{ n: 0 }]);

    expect((await getKidsIManage()).map((k) => [k.displayName, k.itemCount])).toEqual([["Sam", 1]]);
    expect((await getMyListEditor()).items.map((i) => i.title)).toEqual(["Ann's own wish"]);
    expect(
      await db
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.kind, "adult"), eq(members.familyId, ann.member.familyId))),
    ).toHaveLength(2);

    expect(await outcome(removeKidAction(form({ kidId: robinId })))).toEqual({ status: 404 });
  });
});
