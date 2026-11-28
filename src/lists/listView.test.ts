import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { ItemId, MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { members, sessions } from "@/db/schema";
import {
  addAdult,
  addItem,
  addKid,
  claim,
  createFamily,
  type TestMember,
} from "@/db/test-fixtures";
import { itemsOnList } from "@/items/store";
import { getFamilyHomeView, getListView } from "./listView";
import { getHome, getMemberList } from "./queries";

// getListView and the family home on a fresh PGlite database (fake people only), plus the page reads
// that wrap them, driven the way a request does: only the session cookie is faked.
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

/** The Whitfields: Ann and Ben, and Maya, a kid Ann manages. */
async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann");
  const ben = await addAdult(db, familyId, "Ben");
  const maya = await addKid(db, familyId, [ann.id], "Maya");
  return { familyId, ann, ben, maya };
}

/** Every request from here on is signed in as the adult `who`. */
async function signInAs(who: TestMember) {
  const [row] = await db
    .select({ userId: members.userId })
    .from(members)
    .where(eq(members.id, who.id));
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: row.userId!, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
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

describe("getListView", () => {
  it("member can view another member's list in same family", async () => {
    const { ann, ben } = await whitfields();
    await addItem(db, ben, { title: "Hario V60 kit" });
    await addItem(db, ben, { title: "Merino socks" });

    const view = await getListView(db, ann, ben.id);

    expect(view?.owner).toMatchObject({ id: ben.id, displayName: "Ben", kind: "adult" });
    expect(view?.items.map((i) => i.title)).toEqual(["Hario V60 kit", "Merino socks"]);
  });

  it("non-member gets not-found", async () => {
    const { ben } = await whitfields();
    await addItem(db, ben, { title: "Hario V60 kit" });
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Cal");

    expect(await getListView(db, outsider, ben.id)).toBeNull();
    expect(await getListView(db, outsider, randomUUID() as MemberId)).toBeNull();
  });

  it("items are returned with title, url, priceCents, note, imageUrl", async () => {
    const { ann, ben } = await whitfields();
    const id = await addItem(db, ben, {
      title: "Le Creuset 2 qt saucepan",
      url: "https://www.lecreuset.example.test/saucepan",
      priceCents: 210_00,
      note: "The small one!",
      imageUrl: "https://cdn.lecreuset.example.test/saucepan.jpg",
    });
    await addItem(db, ben, { title: "Gel pens", priceCents: null, note: null });

    const view = await getListView(db, ann, ben.id);

    expect(view?.items).toEqual([
      {
        id,
        title: "Le Creuset 2 qt saucepan",
        url: "https://www.lecreuset.example.test/saucepan",
        priceCents: 210_00,
        note: "The small one!",
        imageUrl: "https://cdn.lecreuset.example.test/saucepan.jpg",
        priority: false,
        claim: null,
      },
      expect.objectContaining({ title: "Gel pens", priceCents: null, note: null, imageUrl: null }),
    ]);
  });

  it("lists items in the order they were added even when their timestamps tie", async () => {
    const { ann, ben } = await whitfields();
    // Same createdAt, and ids that sort the opposite way to insertion: only insertion order can win.
    const sameInstant = new Date("2026-11-24T12:00:00.000Z");
    const ids = [
      "ffffffff-0000-4000-8000-000000000000",
      "88888888-0000-4000-8000-000000000000",
      "00000000-0000-4000-8000-000000000000",
    ] as ItemId[];
    for (const [i, id] of ids.entries()) {
      await addItem(db, ben, { id, title: `Wish ${i + 1}`, createdAt: sameInstant });
    }

    const view = await getListView(db, ann, ben.id);

    expect(view?.items.map((i) => i.title)).toEqual(["Wish 1", "Wish 2", "Wish 3"]);
    // The owner's editor (#7) shows the same order as everyone else's view of the list.
    const editor = await itemsOnList(db, {
      id: ben.listId,
      memberId: ben.id,
      ownerKind: "adult",
      familyId: ben.familyId,
    });
    expect(editor.map((i) => i.title)).toEqual(["Wish 1", "Wish 2", "Wish 3"]);
  });

  it("lists top wishes first, then in the order they were added", async () => {
    const { ann, ben } = await whitfields();
    const wishes = [
      { title: "Wish 1", priority: false },
      { title: "Wish 2", priority: true },
      { title: "Wish 3", priority: false },
      { title: "Wish 4", priority: true },
    ];
    for (const wish of wishes) await addItem(db, ben, wish);
    const expected = ["Wish 2", "Wish 4", "Wish 1", "Wish 3"];

    const view = await getListView(db, ann, ben.id);
    expect(view?.items.map((i) => [i.title, i.priority])).toEqual([
      ["Wish 2", true],
      ["Wish 4", true],
      ["Wish 1", false],
      ["Wish 3", false],
    ]);
    // The owner sees the flag and the same order, in their own view and in the editor.
    const own = await getListView(db, ben, ben.id);
    expect(own?.items.map((i) => i.title)).toEqual(expected);
    expect(own?.items.filter((i) => i.priority).map((i) => i.title)).toEqual(["Wish 2", "Wish 4"]);
    const editor = await itemsOnList(db, {
      id: ben.listId,
      memberId: ben.id,
      ownerKind: "adult",
      familyId: ben.familyId,
    });
    expect(editor.map((i) => i.title)).toEqual(expected);
  });

  it("a kid's list names the kid and their managers", async () => {
    const { ben, ann, maya } = await whitfields();
    await addItem(db, maya, { title: "LEGO treehouse" });

    const view = await getListView(db, ben, maya.id);

    expect(view?.owner).toEqual({
      id: maya.id,
      displayName: "Maya",
      kind: "kid",
      managers: [{ id: ann.id, displayName: "Ann" }],
    });
    expect(view?.items.map((i) => i.title)).toEqual(["LEGO treehouse"]);
  });
});

describe("getFamilyHomeView", () => {
  it("puts the viewer's card first, then everyone else with their item counts", async () => {
    const { ann, ben, maya } = await whitfields();
    await addItem(db, ann);
    await addItem(db, maya);
    await addItem(db, maya);
    await addAdult(db, await createFamily(db, "Castillo"), "Cal");

    const home = await getFamilyHomeView(db, ben);

    expect(home?.me).toMatchObject({ id: ben.id, displayName: "Ben", itemCount: 0 });
    expect(home?.others).toEqual([
      expect.objectContaining({ id: ann.id, displayName: "Ann", kind: "adult", itemCount: 1 }),
      expect.objectContaining({
        id: maya.id,
        kind: "kid",
        itemCount: 2,
        managers: [{ id: ann.id, displayName: "Ann" }],
      }),
    ]);
  });
});

describe("getFamilyHomeView: still open", () => {
  it("counts what nobody is getting yet on other lists, and nothing about the viewer's own", async () => {
    const { ann, ben, maya } = await whitfields();
    const annSocks = await addItem(db, ann, { title: "Socks" });
    await addItem(db, ann, { title: "Scarf" });
    const benMug = await addItem(db, ben, { title: "Mug" });
    await addItem(db, ben, { title: "Kite" });
    await addItem(db, ben, { title: "Book" });
    const mayaLego = await addItem(db, maya, { title: "LEGO" });
    // Ben is getting Ann's socks and Maya's LEGO; Ann is getting Ben's mug.
    await claim(db, annSocks, ann, ben.id);
    await claim(db, mayaLego, maya, ben.id);
    await claim(db, benMug, ben, ann.id);

    const forAnn = await getFamilyHomeView(db, ann);
    // Ann's own card: her wish count and nothing derived from claims, not even a zero.
    expect(forAnn?.me).toEqual({
      id: ann.id,
      displayName: "Ann",
      kind: "adult",
      managers: [],
      itemCount: 2,
    });
    expect(forAnn?.others).toEqual([
      expect.objectContaining({ id: ben.id, itemCount: 3, stillOpen: 2 }),
      // Ann manages Maya: like anyone but Maya, she sees that the LEGO is taken.
      expect.objectContaining({ id: maya.id, itemCount: 1, stillOpen: 0 }),
    ]);

    const forBen = await getFamilyHomeView(db, ben);
    expect(forBen?.me).not.toHaveProperty("stillOpen");
    expect(forBen?.me.itemCount).toBe(3);
    expect(forBen?.others).toEqual([
      expect.objectContaining({ id: ann.id, itemCount: 2, stillOpen: 1 }),
      expect.objectContaining({ id: maya.id, itemCount: 1, stillOpen: 0 }),
    ]);
  });
});

describe("list pages for the signed-in member", () => {
  it("open a family member's list", async () => {
    const { ann, ben } = await whitfields();
    await addItem(db, ben, { title: "Merino socks" });
    await signInAs(ann);

    expect(await outcome(getMemberList(ben.id))).toEqual({
      value: {
        viewerId: ann.id,
        list: expect.objectContaining({
          items: [expect.objectContaining({ title: "Merino socks" })],
        }),
        // These fixtures record no creator, like a family made by pre-#50 code, so Ann, the
        // longest-standing adult, counts as it and may remove Ben (see leave.test.ts).
        removal: { blockedBy: [] },
      },
    });
  });

  it("404s for a member of another family, an unknown id and a malformed id", async () => {
    const { ben } = await whitfields();
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Cal");
    await signInAs(outsider);

    expect(await outcome(getMemberList(ben.id))).toEqual({ status: 404 });
    expect(await outcome(getMemberList(randomUUID()))).toEqual({ status: 404 });
    expect(await outcome(getMemberList("not-a-member"))).toEqual({ status: 404 });
  });

  it("sends you to your own editor when you open your own list", async () => {
    const { ann } = await whitfields();
    await signInAs(ann);
    expect(await outcome(getMemberList(ann.id))).toEqual({ redirect: "/my-list" });
    expect(await outcome(getMemberList(ann.id.toUpperCase()))).toEqual({ redirect: "/my-list" });
  });

  it("opens a member's list whatever the letter case of their id", async () => {
    const { ann, ben } = await whitfields();
    await signInAs(ann);
    expect(await outcome(getMemberList(ben.id.toUpperCase()))).toEqual({
      value: {
        viewerId: ann.id,
        list: expect.objectContaining({ owner: expect.objectContaining({ id: ben.id }) }),
        removal: { blockedBy: [] },
      },
    });
  });

  it("sends a signed-out visitor to sign in", async () => {
    const { ben } = await whitfields();
    expect(await outcome(getMemberList(ben.id))).toEqual({ redirect: "/sign-in" });
  });

  it("404s the family home for someone outside the family", async () => {
    const { familyId } = await whitfields();
    await signInAs(await addAdult(db, await createFamily(db, "Castillo"), "Cal"));
    expect(await outcome(getHome(familyId))).toEqual({ status: 404 });
  });
  it("404s the family home when the viewer is removed mid-request", async () => {
    const { familyId, ben } = await whitfields();
    await signInAs(ben);
    // Ben is removed after the session resolved his membership, before the roster is read.
    const client = db.$client;
    const query = client.query.bind(client);
    let armed = true;
    client.query = (async (text: string, ...rest: unknown[]) => {
      if (armed && /^select "id", "display_name", "kind" from "members"/.test(text)) {
        armed = false;
        await query("delete from members where id = $1", [ben.id]);
      }
      return (query as (...args: unknown[]) => Promise<unknown>)(text, ...rest);
    }) as typeof client.query;
    try {
      expect(await outcome(getHome(familyId))).toEqual({ status: 404 });
    } finally {
      client.query = query;
    }
    expect(armed).toBe(false);
  });
});
