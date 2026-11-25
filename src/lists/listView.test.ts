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

  it("items are returned with title, url, priceCents, note", async () => {
    const { ann, ben } = await whitfields();
    const id = await addItem(db, ben, {
      title: "Le Creuset 2 qt saucepan",
      url: "https://www.lecreuset.example.test/saucepan",
      priceCents: 210_00,
      note: "The small one!",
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
      },
      expect.objectContaining({ title: "Gel pens", priceCents: null, note: null }),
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

  it("carries no claim info, even for an item someone claimed", async () => {
    const { ann, ben } = await whitfields();
    const item = await addItem(db, ben);
    await claim(db, item, ben, ann.id);

    const view = await getListView(db, ann, ben.id);

    expect(view?.items).toHaveLength(1);
    expect(Object.keys(view!.items[0]).sort()).toEqual(
      ["id", "note", "priceCents", "title", "url"].sort(),
    );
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

    expect(home.me).toMatchObject({ id: ben.id, displayName: "Ben", itemCount: 0 });
    expect(home.others).toEqual([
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
});
