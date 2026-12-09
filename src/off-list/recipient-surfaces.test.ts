import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { eq } from "drizzle-orm";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdultMember } from "@/auth/current";
import { getAccount } from "@/account/queries";
import { accountTab, familyTab, myListTab, readMyList, shoppingTab } from "@/app/tabData";
import { GET as health } from "@/app/api/health/route";
import { claimItem } from "@/claims/actions";
import { getMyShoppingList } from "@/claims/queries";
import { getShoppingList } from "@/claims/shopping";
import { getDb } from "@/db";
import { offListGiftsVisibleTo } from "@/db/off-list-gifts";
import type { PgliteDb } from "@/db/pglite";
import { members, sessions } from "@/db/schema";
import { addAdult, addItem, addKid, createFamily, type TestMember } from "@/db/test-fixtures";
import { getImportScreen } from "@/drafts/queries";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { saveItem } from "@/items/actions";
import { getKidListEditor, getMyListEditor, getMyListPage } from "@/items/editor";
import { getKidsIManage } from "@/kids/queries";
import { getFamilyHomeView, getGiverList, getListView } from "@/lists/listView";
import { getHome, getMemberList, memberPage } from "@/lists/queries";
import { removeOffListGift, saveOffListGift } from "./actions";
import { offListInput } from "./input";
import { addOffListGift } from "./store";

// The recipient of a gift bought off their list (DER-90) never learns of it. Every page data
// loader, tab cache, server action and route handler that runs for the signed-in recipient is
// called here, once before and once after the family records gifts for them, and the two answers
// must serialize to exactly the same JSON: no title, note, link or id, and no count that moved.
// A source scan below pins the only path to the gifts, so a new loader can't reach them unseen.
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
const updateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag,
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
  updateTag.mockClear();
});

const adult = (m: TestMember): AdultMember => ({ id: m.id, familyId: m.familyId, kind: "adult" });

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

async function outcome(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    const value = await run();
    return { value: value instanceof Response ? await value.json() : value };
  } catch (error) {
    if (isRedirectError(error)) return { redirect: getURLFromRedirectError(error) };
    if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
    throw error;
  }
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const SECRETS = {
  title: "Hand-knit fair isle sweater",
  note: "Hidden in the hall closet",
  url: "https://knits.example.test/fair-isle",
};

/**
 * What the signed-in recipient `ann` gets from each surface. `guess` is a gift id she might send:
 * a made-up one before any gift exists, the real one after.
 */
async function recipientSurfaces(
  ann: TestMember,
  maya: TestMember,
  wish: string,
  guess: string,
): Promise<Record<string, Outcome>> {
  const familyId = (await getMyFamily())!.id;
  const surfaces: Record<string, () => Promise<unknown>> = {
    familyTab,
    myListTab,
    shoppingTab,
    accountTab,
    "readMyList(/add)": () => readMyList("/add"),
    getHome: () => getHome(familyId),
    getMyListPage: () => getMyListPage(),
    getMyListEditor: () => getMyListEditor(),
    getMyShoppingList,
    getAccount,
    getInviteSettings: () => getInviteSettings(familyId),
    getKidsIManage,
    "getKidListEditor(maya)": () => getKidListEditor(maya.id),
    "getImportScreen(own)": () => getImportScreen(null),
    "memberPage(own id)": () => memberPage(ann.id),
    "getMemberList(own id)": () => getMemberList(ann.id),
    "getListView(own)": () => getListView(db, ann, ann.id),
    "getGiverList(own)": () => getGiverList(db, ann, ann.id),
    getFamilyHomeView: () => getFamilyHomeView(db, ann),
    getShoppingList: () => getShoppingList(db, ann),
    "offListGiftsVisibleTo(own)": () => offListGiftsVisibleTo(db, ann.id, ann.id),
    "GET /api/health": health,
    "claimItem(own wish)": () => claimItem(wish),
    "saveItem(own wish)": () =>
      saveItem(
        { status: "idle" },
        form({ itemId: wish, title: "Merino socks", url: "", price: "", note: "", image: "" }),
      ),
    "saveOffListGift(edit guess)": () =>
      saveOffListGift(
        { status: "idle" },
        form({ giftId: guess, title: "Mine now", url: "", note: "" }),
      ),
    "saveOffListGift(for self)": () =>
      saveOffListGift(
        { status: "idle" },
        form({ recipientId: ann.id, title: SECRETS.title, url: "", note: "" }),
      ),
    "removeOffListGift(guess)": () => removeOffListGift(form({ giftId: guess })),
  };
  const answers: Record<string, Outcome> = {};
  for (const [name, run] of Object.entries(surfaces)) answers[name] = await outcome(run);
  return answers;
}

describe("everything the recipient can call", () => {
  it("answers exactly the same before and after gifts are recorded for them", async () => {
    const familyId = await createFamily(db, "Whitfield");
    const ann = await addAdult(db, familyId, "Ann Whitfield");
    const ben = await addAdult(db, familyId, "Ben Okafor");
    const cal = await addAdult(db, familyId, "Cal Whitfield");
    const maya = await addKid(db, familyId, [ann.id], "Maya");
    const wish = await addItem(db, ann, { title: "Merino socks", url: null, priceCents: null });
    await addItem(db, maya, { title: "Kite" });
    await signInAs(ann);

    const before = await recipientSurfaces(ann, maya, wish, randomUUID());

    await addOffListGift(db, adult(ben), ann.id, offListInput.parse(SECRETS));
    await addOffListGift(
      db,
      adult(cal),
      ann.id,
      offListInput.parse({ title: "Bird feeder", url: "", note: "" }),
    );
    const gifts = await offListGiftsVisibleTo(db, ben.id, ann.id);
    expect(gifts.map((g) => g.title)).toEqual([SECRETS.title, "Bird feeder"]);
    updateTag.mockClear();

    const after = await recipientSurfaces(ann, maya, wish, gifts[0].id);

    expect(after).toEqual(before);
    const json = JSON.stringify(after);
    for (const leak of [
      SECRETS.title,
      SECRETS.note,
      SECRETS.url,
      "Bird feeder",
      '"offList"',
      ...gifts.map((g) => g.id),
    ]) {
      expect(json).not.toContain(leak);
    }
    // The recipient's own pages answered as usual, so the sweep did reach them.
    expect(after["getMyListPage"]).toEqual({
      value: expect.objectContaining({
        items: [expect.objectContaining({ title: "Merino socks" })],
      }),
    });
    expect(after["memberPage(own id)"]).toEqual({ value: { to: "my-list" } });
    expect(after["getMemberList(own id)"]).toEqual({ redirect: "/my-list" });
    expect(after["getGiverList(own)"]).toEqual({ value: null });
    expect(after["saveOffListGift(edit guess)"]).toEqual({ status: 404 });
    expect(after["saveOffListGift(for self)"]).toEqual({ status: 404 });
    expect(after["removeOffListGift(guess)"]).toEqual({ status: 404 });
    // Only the wish edit wrote anything; no gift action refreshed her page.
    expect(updateTag).toHaveBeenCalledTimes(1);

    // The same gifts reach everyone else: the sweep would have seen them had they leaked.
    await signInAs(cal);
    const asCal = await getMemberList(ann.id);
    expect(JSON.stringify(asCal)).toContain(SECRETS.note);
    expect(asCal.list.offList).toEqual([
      {
        id: gifts[0].id,
        title: SECRETS.title,
        note: SECRETS.note,
        url: SECRETS.url,
        giverName: "Ben Okafor",
        byMe: false,
      },
      expect.objectContaining({ title: "Bird feeder", giverName: "Cal Whitfield", byMe: true }),
    ]);
    // Never the giver's id.
    expect(JSON.stringify(asCal.list.offList)).not.toContain(ben.id);
  });
});

describe("the only path to off-list gifts", () => {
  const ROOT = join(import.meta.dirname, "..", "..");

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  }

  function using(pattern: RegExp): string[] {
    return sources(join(ROOT, "src"))
      .filter((path) => pattern.test(readFileSync(path, "utf8")))
      .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
      .sort();
  }

  it("reads them only in getGiverList, which only the member page's loader calls", () => {
    // The table itself is under an ESLint import ban outside src/db and src/off-list.
    expect(using(/@\/db\/off-list-gifts|\.\/off-list-gifts/)).toEqual(["src/lists/listView.ts"]);
    expect(using(/\bgetGiverList\(/)).toEqual(["src/lists/listView.ts", "src/lists/queries.ts"]);
    expect(using(/\bgetMemberList\(/)).toEqual([
      "src/app/members/[memberId]/page.tsx",
      "src/lists/queries.ts",
    ]);
    expect(using(/\boffList\b/)).toEqual([
      "src/app/members/[memberId]/page.tsx",
      "src/lists/listView.ts",
    ]);
  });
});
