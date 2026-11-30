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
import type { PgliteDb } from "@/db/pglite";
import { items, lists, members, sessions, users } from "@/db/schema";
import { createFamily, joinFamily } from "@/family/actions";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { removeItem, saveItem } from "./actions";
import { getMyListEditor } from "./editor";

// Drives the wish server actions the way a request does: only the session cookie is faked (as in
// src/family/family.test.ts), and every query goes to a fresh PGlite database.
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
// refresh() re-renders the page after an action; outside a real request there is no page.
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

type Person = { userId: string };

async function person(name: string): Promise<Person> {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test` })
    .returning();
  return { userId: user.id };
}

async function signInAs(who: Person) {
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

/** A signed-in member of a new family (who is left signed in), and the family's invite token. */
async function founder(name: string) {
  const who = await person(name);
  await signInAs(who);
  await createFamily({}, form({ name: `${name}'s family` })).catch(() => {});
  const family = (await getMyFamily())!;
  const { token } = await getInviteSettings(family.id);
  return { who, token: token! };
}

async function joiner(name: string, token: string) {
  const who = await person(name);
  await signInAs(who);
  await joinFamily(form({ token })).catch(() => {});
  return who;
}

const SWEATER = {
  title: "Patagonia Better Sweater",
  url: "patagonia.com/product/better-sweater",
  price: "$139",
  note: "Quarter-zip",
  image: "patagonia.com/img/better-sweater.jpg",
};

async function myItems() {
  return (await getMyListEditor()).items;
}

async function allItems() {
  return db.select({ id: items.id, title: items.title }).from(items);
}

describe("my list editor", () => {
  it("owner can add/edit/delete own item", async () => {
    await founder("Ann");
    expect(await myItems()).toEqual([]);

    expect(await saveItem({ status: "idle" }, form(SWEATER))).toEqual({ status: "saved" });
    const [added] = await myItems();
    expect(added).toEqual({
      id: added.id,
      title: "Patagonia Better Sweater",
      url: "https://patagonia.com/product/better-sweater",
      priceCents: 13900,
      note: "Quarter-zip",
      imageUrl: "https://patagonia.com/img/better-sweater.jpg",
      priority: false,
    });

    const edited = { itemId: added.id, title: "Better Sweater, navy", url: "https://rei.com/s" };
    expect(
      await saveItem({ status: "idle" }, form({ ...edited, price: "24.99", note: "", image: "" })),
    ).toEqual({ status: "saved" });
    expect(await myItems()).toEqual([
      {
        id: added.id,
        title: "Better Sweater, navy",
        url: "https://rei.com/s",
        priceCents: 2499,
        note: null,
        imageUrl: null,
        priority: false,
      },
    ]);

    expect(await outcome(removeItem(form({ itemId: added.id })))).toEqual({ value: undefined });
    expect(await myItems()).toEqual([]);
  });

  it('a wish with no link, like "Socks", saves and loads; an edit can clear or add a link (#90)', async () => {
    await founder("Ann");
    const socks = { title: "Socks", url: "", price: "", note: "", image: "" };
    expect(await saveItem({ status: "idle" }, form(socks))).toEqual({ status: "saved" });
    const [added] = await myItems();
    expect(added).toEqual({
      id: added.id,
      title: "Socks",
      url: null,
      priceCents: null,
      note: null,
      imageUrl: null,
      priority: false,
    });
    const [row] = await db.select({ url: items.url }).from(items).where(eq(items.id, added.id));
    expect(row).toEqual({ url: null });

    const linked = { ...socks, itemId: added.id, url: "darntough.com/socks" };
    expect(await saveItem({ status: "idle" }, form(linked))).toEqual({ status: "saved" });
    expect((await myItems())[0].url).toBe("https://darntough.com/socks");
    expect(await saveItem({ status: "idle" }, form({ ...linked, url: "  " }))).toEqual({
      status: "saved",
    });
    expect((await myItems())[0].url).toBeNull();
  });

  it("non-owner non-manager cannot mutate item", async () => {
    const { who: ann, token } = await founder("Ann");
    await saveItem({ status: "idle" }, form(SWEATER));
    const [annsItem] = await myItems();

    // Same family, not the owner; and someone from another family.
    const ben = await joiner("Ben", token);
    const { who: zoe } = await founder("Zoe");
    for (const intruder of [ben, zoe]) {
      await signInAs(intruder);
      const edit = form({ ...SWEATER, itemId: annsItem.id, title: "Mine now" });
      expect(await outcome(saveItem({ status: "idle" }, edit))).toEqual({ status: 404 });
      expect(await outcome(removeItem(form({ itemId: annsItem.id })))).toEqual({ status: 404 });
      // Invalid fields don't leak whether the item exists either.
      const invalidEdit = form({ itemId: annsItem.id, title: "", url: "", price: "", note: "" });
      expect(await outcome(saveItem({ status: "idle" }, invalidEdit))).toEqual({ status: 404 });
    }

    // An add always lands on the actor's own list, whatever owner or list it claims to target.
    await signInAs(ben);
    const [annsList] = await db
      .select({ listId: lists.id, memberId: lists.memberId })
      .from(lists)
      .innerJoin(members, eq(members.id, lists.memberId))
      .where(eq(members.userId, ann.userId));
    const sneaky = {
      ...SWEATER,
      title: "Ben's pick",
      ...annsList,
      ownerMemberId: annsList.memberId,
    };
    await saveItem({ status: "idle" }, form(sneaky));
    expect((await myItems()).map((i) => i.title)).toEqual(["Ben's pick"]);

    await signInAs(ann);
    expect(await myItems()).toEqual([annsItem]);
  });

  it("owner can flag a top wish and clear it again", async () => {
    await founder("Ann");
    // The form sends the checkbox only when it is ticked, whatever its value.
    await saveItem({ status: "idle" }, form({ ...SWEATER, priority: "on" }));
    await saveItem({ status: "idle" }, form({ ...SWEATER, title: "Wool hat" }));
    expect((await myItems()).map((i) => [i.title, i.priority])).toEqual([
      ["Patagonia Better Sweater", true],
      ["Wool hat", false],
    ]);

    const [sweater, hat] = await myItems();
    await saveItem({ status: "idle" }, form({ ...SWEATER, itemId: sweater.id }));
    await saveItem(
      { status: "idle" },
      form({ ...SWEATER, itemId: hat.id, title: "Wool hat", priority: "on" }),
    );
    expect((await myItems()).map((i) => [i.title, i.priority])).toEqual([
      ["Wool hat", true],
      ["Patagonia Better Sweater", false],
    ]);
  });

  it("only the list's editor can flag a top wish", async () => {
    const { who: ann, token } = await founder("Ann");
    await saveItem({ status: "idle" }, form(SWEATER));
    const [annsItem] = await myItems();

    const ben = await joiner("Ben", token);
    const { who: zoe } = await founder("Zoe");
    for (const intruder of [ben, zoe]) {
      await signInAs(intruder);
      const flag = form({ ...SWEATER, itemId: annsItem.id, priority: "on" });
      expect(await outcome(saveItem({ status: "idle" }, flag))).toEqual({ status: 404 });
    }

    await signInAs(ann);
    expect(await myItems()).toEqual([{ ...annsItem, priority: false }]);
  });

  it("signed out cannot mutate item", async () => {
    await founder("Ann");
    await saveItem({ status: "idle" }, form(SWEATER));
    const [annsItem] = await myItems();
    const before = await allItems();

    requestCookie = "";
    expect(await outcome(saveItem({ status: "idle" }, form(SWEATER)))).toEqual({
      redirect: "/sign-in?callbackUrl=%2Fmy-list",
    });
    expect(await outcome(removeItem(form({ itemId: annsItem.id })))).toMatchObject({
      redirect: expect.stringMatching(/^\/sign-in/),
    });
    expect(await allItems()).toEqual(before);
  });

  it("invalid input returns field errors and the typed values, and saves nothing", async () => {
    await founder("Ann");
    const bad = {
      title: "Lamp",
      url: "javascript:alert(1)",
      price: "-5",
      note: "",
      image: "javascript:alert(2)",
    };
    // A ticked "Top wish" comes back ticked, so the redrawn form keeps it.
    expect(await saveItem({ status: "idle" }, form({ ...bad, priority: "on" }))).toEqual({
      status: "invalid",
      errors: {
        url: "Paste a web link that starts with https://",
        price: "Price can't be negative.",
        image: "Paste an image link that starts with https://",
      },
      values: { ...bad, priority: true },
    });
    expect(await myItems()).toEqual([]);
  });

  it("an unknown or malformed item id is a 404", async () => {
    await founder("Ann");
    for (const itemId of [randomUUID(), "not-a-uuid"]) {
      expect(await outcome(removeItem(form({ itemId })))).toEqual({ status: 404 });
      expect(await outcome(saveItem({ status: "idle" }, form({ ...SWEATER, itemId })))).toEqual({
        status: 404,
      });
    }
  });
});
