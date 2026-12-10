import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { eq } from "drizzle-orm";
import ts from "typescript";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdultMember } from "@/auth/current";
import { renameSelfAction } from "@/account/actions";
import { getAccount } from "@/account/queries";
import { accountTab, familyTab, myListTab, readMyList, shoppingTab } from "@/app/tabData";
import { GET as health } from "@/app/api/health/route";
import { GET as viewer } from "@/app/api/viewer/route";
import {
  chipIn,
  claimItem,
  leaveChipIn,
  setBought,
  setChipIn,
  unclaimItem,
} from "@/claims/actions";
import { getMyShoppingList } from "@/claims/queries";
import { getShoppingList } from "@/claims/shopping";
import { getDb } from "@/db";
import { offListGiftsVisibleTo } from "@/db/off-list-gifts";
import type { FamilyId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { members, sessions } from "@/db/schema";
import {
  addAdult,
  addItem,
  addKid,
  claim,
  createFamily,
  nextMillisecond,
  type TestMember,
} from "@/db/test-fixtures";
import {
  approveAllDrafts,
  approveDraft,
  discardDraft,
  importLinks,
  lookUpDrafts,
} from "@/drafts/actions";
import { getImportScreen } from "@/drafts/queries";
import {
  createFamily as createFamilyAction,
  joinFamily,
  leaveFamilyAction,
  removeMemberAction,
  resetInvite,
} from "@/family/actions";
import { getInviteSettings, getJoinDecision, getMyFamily, getMyMember } from "@/family/queries";
import { rotateInvite } from "@/family/store";
import { removeItem, saveItem } from "@/items/actions";
import { getKidListEditor, getMyListEditor, getMyListPage } from "@/items/editor";
import { addKidAction, removeKidAction, renameKidAction } from "@/kids/actions";
import { getKidsIManage } from "@/kids/queries";
import { previewLink } from "@/links/actions";
import { getFamilyHomeView, getGiverList, getListView } from "@/lists/listView";
import { getHome, getMemberList, memberPage } from "@/lists/queries";
import { removeOffListGift, saveOffListGift } from "./actions";
import { offListInput } from "./input";
import { offListGiftsIGave, type GivenTo, type ShoppingTab } from "./shopping";
import { addOffListGift } from "./store";

// The recipient of a gift bought off their list (DER-90) never learns of it. Every page data
// loader, tab cache, server action and route handler that runs for the signed-in recipient is
// called here, once before and once after the family records gifts for them, and the two answers
// must serialize to exactly the same JSON: no title, note, link or id, and no count that moved.
// Every page, layout, route handler and server action is listed below (CODE), with the calls here
// that run its data or why it is exempt, and a new one fails the test until it is added. A source
// scan pins the only path to the gifts, so a new loader can't reach them unseen.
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

type Outcome =
  | { redirect: string }
  | { status: number }
  | { value: unknown }
  | { response: { status: number; headers: Record<string, string>; bytes: number; body: string } };

async function outcome(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    const value = await run();
    if (value instanceof Response) {
      // Its headers and length too: an ETag or a Content-Length that moved would tell.
      const body = await value.text();
      const headers = Object.fromEntries(value.headers);
      const bytes = Buffer.byteLength(body);
      return { response: { status: value.status, headers, bytes, body } };
    }
    return { value };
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

type Probe = {
  ann: TestMember;
  maya: TestMember;
  wish: string;
  /** A gift id she might send: a made-up one before any gift exists, the real one after. */
  guess: string;
  familyId: FamilyId;
  invite: string;
};

/** Everything the signed-in recipient `ann` can call, by name; CODE says what each one covers. */
function surfaceTable({ ann, maya, wish, guess, familyId, invite }: Probe) {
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
    getMyMember,
    getInviteSettings: () => getInviteSettings(familyId),
    "getJoinDecision(own invite)": () => getJoinDecision(invite),
    getKidsIManage,
    "getKidListEditor(maya)": () => getKidListEditor(maya.id),
    "getImportScreen(own)": () => getImportScreen(null),
    "getImportScreen(maya)": () => getImportScreen(maya.id),
    "memberPage(own id)": () => memberPage(ann.id),
    "getMemberList(own id)": () => getMemberList(ann.id),
    "getListView(own)": () => getListView(db, ann, ann.id),
    "getGiverList(own)": () => getGiverList(db, ann, ann.id),
    getFamilyHomeView: () => getFamilyHomeView(db, ann),
    getShoppingList: () => getShoppingList(db, ann),
    offListGiftsIGave: () => offListGiftsIGave(db, ann),
    "offListGiftsVisibleTo(own)": () => offListGiftsVisibleTo(db, ann.id, ann.id),
    "GET /api/health": health,
    "GET /api/viewer": viewer,
    // Writes she can make, with what changes nothing (her own name, a guessed id): what comes back
    // must not depend on the gifts either.
    "renameSelfAction(same name)": () =>
      renameSelfAction({ status: "idle" }, form({ memberId: ann.id, name: "Ann Whitfield" })),
    "claimItem(own wish)": () => claimItem(wish),
    "unclaimItem(own wish, guess)": () => unclaimItem(wish, guess, true),
    "setBought(own wish, guess)": () => setBought(wish, guess, true),
    "setChipIn(own wish, guess)": () => setChipIn(wish, guess, true),
    "chipIn(own wish, guess)": () => chipIn(wish, guess),
    "leaveChipIn(own wish, guess)": () => leaveChipIn(wish, guess),
    "importLinks(no links)": () => importLinks({ text: "nothing to import" }),
    "lookUpDrafts(guess)": () => lookUpDrafts({ ids: [guess] }),
    "approveDraft(guess)": () =>
      approveDraft(
        { status: "idle" },
        form({
          draftId: guess,
          title: "Mine now",
          url: "https://shop.example.test/mine",
          price: "",
          note: "",
          image: "",
        }),
      ),
    "discardDraft(guess)": () => discardDraft({ draftId: guess }),
    "approveAllDrafts(guess)": () => approveAllDrafts({ drafts: [{ id: guess, title: "Mine" }] }),
    "createFamily(no name)": () => createFamilyAction({}, form({ name: "" })),
    "joinFamily(own invite)": () => joinFamily(form({ token: invite })),
    "resetInvite(guess)": () => resetInvite(form({ familyId: guess })),
    "leaveFamilyAction(guess)": () =>
      leaveFamilyAction({ status: "idle" }, form({ memberId: guess })),
    "removeMemberAction(guess)": () =>
      removeMemberAction({ status: "idle" }, form({ memberId: guess })),
    "saveItem(own wish)": () =>
      saveItem(
        { status: "idle" },
        form({ itemId: wish, title: "Merino socks", url: "", price: "", note: "", image: "" }),
      ),
    "removeItem(guess)": () => removeItem(form({ itemId: guess })),
    "addKidAction(no name)": () => addKidAction({ status: "idle" }, form({ name: "" })),
    "renameKidAction(maya, same name)": () =>
      renameKidAction({ status: "idle" }, form({ kidId: maya.id, name: "Maya" })),
    "removeKidAction(guess)": () => removeKidAction(form({ kidId: guess })),
    "previewLink(loopback)": () => previewLink("http://127.0.0.1/"),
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
  return surfaces;
}

/** What `ann` gets from each surface, and how many times each one refreshed the tabs. */
async function recipientSurfaces(ann: TestMember, maya: TestMember, wish: string, guess: string) {
  const familyId = (await getMyFamily())!.id;
  const { token } = await getInviteSettings(familyId);
  const table = surfaceTable({ ann, maya, wish, guess, familyId, invite: token! });
  const answers: Record<string, Outcome> = {};
  const refreshes: Record<string, number> = {};
  for (const [name, run] of Object.entries(table)) {
    const calls = updateTag.mock.calls.length;
    answers[name] = await outcome(run);
    refreshes[name] = updateTag.mock.calls.length - calls;
  }
  return { answers, refreshes };
}

describe("everything the recipient can call", () => {
  it("answers exactly the same before and after gifts are recorded for them", async () => {
    const familyId = await createFamily(db, "Whitfield");
    // Family order is (created_at, id); each waits a millisecond so the order is the one written.
    const ann = await addAdult(db, familyId, "Ann Whitfield");
    await nextMillisecond();
    const ben = await addAdult(db, familyId, "Ben Okafor");
    await nextMillisecond();
    const cal = await addAdult(db, familyId, "Cal Whitfield");
    await nextMillisecond();
    const maya = await addKid(db, familyId, [ann.id], "Maya");
    const wish = await addItem(db, ann, { title: "Merino socks", url: null, priceCents: null });
    await addItem(db, maya, { title: "Kite" });
    // Her own shopping (DER-105): a wish of Ben's she claimed, and a gift off Cal's list. Her
    // shopping list then shows people, with the off-list section under each: still nothing for her.
    const mug = await addItem(db, ben, { title: "Ben's mug" });
    await claim(db, mug, ben, ann.id);
    await addOffListGift(
      db,
      adult(ann),
      cal.id,
      offListInput.parse({ title: "Cal's book", url: "", note: "" }),
    );
    // An invite she can open and join through, as a member already.
    await rotateInvite(db, familyId, ann.id);
    await signInAs(ann);

    const { answers: before } = await recipientSurfaces(ann, maya, wish, randomUUID());

    await addOffListGift(db, adult(ben), ann.id, offListInput.parse(SECRETS));
    await nextMillisecond();
    await addOffListGift(
      db,
      adult(cal),
      ann.id,
      offListInput.parse({ title: "Bird feeder", url: "", note: "" }),
    );
    const gifts = await offListGiftsVisibleTo(db, ben.id, ann.id);
    expect(gifts.map((g) => g.title)).toEqual([SECRETS.title, "Bird feeder"]);
    updateTag.mockClear();

    const { answers: after, refreshes } = await recipientSurfaces(ann, maya, wish, gifts[0].id);

    expect(after).toEqual(before);
    const json = JSON.stringify(after);
    for (const leak of [
      SECRETS.title,
      SECRETS.note,
      SECRETS.url,
      "Bird feeder",
      ...gifts.map((g) => g.id),
    ]) {
      expect(json).not.toContain(leak);
    }
    // Off-list data reaches her only on her shopping tab (DER-105), and there only as a giver: the
    // gifts she bought, for people who aren't her. The key may appear only as `people[*].offList`
    // there; it is renamed below, its contents kept, so any other "offList" anywhere she gets it
    // (a `totals.offList`, a key inside a gift) still fails.
    const SHOPPING_TAB = ["shoppingTab", "getMyShoppingList"];
    const offListRenamed = (answer: unknown) => {
      const { value, ...rest } = answer as { value: ShoppingTab };
      const people = value.people.map(({ offList, ...person }) => ({ ...person, given: offList }));
      return { ...rest, value: { ...value, people } };
    };
    for (const [name, answer] of Object.entries(after)) {
      const scanned = SHOPPING_TAB.includes(name) ? offListRenamed(answer) : answer;
      expect(JSON.stringify(scanned), name).not.toContain("offList");
    }
    for (const name of SHOPPING_TAB) {
      const { people } = (after[name] as { value: ShoppingTab }).value;
      for (const person of people) {
        expect(person.id, name).not.toBe(ann.id);
        for (const gift of person.offList) expect(gift.giverId, name).toBe(ann.id);
      }
    }
    const given = (after["offListGiftsIGave"] as { value: GivenTo[] }).value;
    expect(given.map((g) => g.person.id)).not.toContain(ann.id);
    for (const gift of given.flatMap((g) => g.gifts)) expect(gift.giverId).toBe(ann.id);
    // The recipient's own pages answered as usual, so the sweep did reach them.
    expect(after["getMyListPage"]).toEqual({
      value: expect.objectContaining({
        items: [expect.objectContaining({ title: "Merino socks" })],
      }),
    });
    expect(after["memberPage(own id)"]).toEqual({ value: { to: "my-list" } });
    expect(after["getMemberList(own id)"]).toEqual({ redirect: "/my-list" });
    expect(after["getGiverList(own)"]).toEqual({ value: null });
    // Her shopping tab (DER-105): her claim, her own gift off Cal's list, and no person for her.
    const herShopping = {
      value: expect.objectContaining({
        people: [
          expect.objectContaining({
            id: ben.id,
            entries: [expect.objectContaining({ title: "Ben's mug" })],
            offList: [],
          }),
          expect.objectContaining({
            id: cal.id,
            entries: [],
            offList: [expect.objectContaining({ title: "Cal's book", giverId: ann.id })],
          }),
        ],
      }),
    };
    expect(after["shoppingTab"]).toEqual(herShopping);
    expect(after["getMyShoppingList"]).toEqual(herShopping);
    expect(after["offListGiftsIGave"]).toEqual({
      value: [
        { person: { id: ben.id, displayName: "Ben Okafor" }, gifts: [] },
        { person: { id: cal.id, displayName: "Cal Whitfield" }, gifts: [expect.anything()] },
        { person: { id: maya.id, displayName: "Maya" }, gifts: [] },
      ],
    });
    expect(after["saveOffListGift(edit guess)"]).toEqual({ status: 404 });
    expect(after["saveOffListGift(for self)"]).toEqual({ status: 404 });
    expect(after["removeOffListGift(guess)"]).toEqual({ status: 404 });
    expect(after["getJoinDecision(own invite)"]).toEqual({
      value: expect.objectContaining({ status: "member" }),
    });
    expect(after["joinFamily(own invite)"]).toEqual({ redirect: "/" });
    expect(after["approveDraft(guess)"]).toEqual({ status: 404 });
    expect(after["getImportScreen(maya)"]).toEqual({
      value: expect.objectContaining({ kid: expect.objectContaining({ displayName: "Maya" }) }),
    });
    // Her routes answered with the same status, headers and length, an ETag or Content-Length
    // included wherever one is set.
    for (const route of ["GET /api/health", "GET /api/viewer"]) {
      expect(after[route], route).toEqual({ response: expect.objectContaining({ status: 200 }) });
      expect(after[route], route).toEqual(before[route]);
    }
    // The wish edit wrote; no gift action refreshed her page.
    expect(refreshes["saveItem(own wish)"]).toBe(1);
    for (const name of Object.keys(refreshes).filter((n) => n.includes("OffList"))) {
      expect(refreshes[name], name).toBe(0);
    }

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
    // Ben's shopping tab has his, under Ann; Cal's has his own only.
    await signInAs(ben);
    const bens = await shoppingTab();
    expect(bens.people).toEqual([
      expect.objectContaining({
        id: ann.id,
        offList: [expect.objectContaining({ title: SECRETS.title, note: SECRETS.note })],
      }),
    ]);
    await signInAs(cal);
    expect((await shoppingTab()).people).toEqual([
      expect.objectContaining({
        id: ann.id,
        offList: [expect.objectContaining({ title: "Bird feeder" })],
      }),
    ]);
  });
});

const TEST_ONLY = "Test builds only (isSeedEnabled): a 404 in production, never the family's data.";
const DEV_UI =
  "Design gallery (src/app/dev/gate.ts): a 404 in a production build unless GIFT_DEV_UI=1 was " +
  "set when it was built (the e2e suite only), drawn from fixtures.";
const AUTH =
  "Auth.js sign-in, sign-out and session JSON (/api/auth/session: her own id, name, email and " +
  "image, src/auth/config.ts): a redirect, a session cookie, or her own account, from the auth tables.";

/**
 * Every page, layout and route handler under src/app, and every exported server action, with the
 * recipient calls above that run its data (`by`), or why nothing of hers can come from it.
 */
const CODE: Record<string, { by: string[] } | { exempt: string }> = {
  "src/app/layout.tsx": { exempt: "Fonts, metadata and inline scripts; reads no session or data." },
  "src/app/page.tsx": { by: ["familyTab"] },
  "src/app/account/page.tsx": { by: ["accountTab"] },
  "src/app/add/page.tsx": { by: ["readMyList(/add)"] },
  "src/app/help/share/page.tsx": { by: ["getMyMember"] },
  "src/app/join/[token]/page.tsx": { by: ["getJoinDecision(own invite)"] },
  "src/app/kids/page.tsx": { by: ["getKidsIManage"] },
  "src/app/members/[memberId]/page.tsx": { by: ["getMemberList(own id)"] },
  "src/app/members/[memberId]/edit/page.tsx": { by: ["getKidListEditor(maya)"] },
  "src/app/members/[memberId]/import/page.tsx": { by: ["getImportScreen(maya)"] },
  "src/app/my-list/page.tsx": { by: ["myListTab"] },
  "src/app/my-list/import/page.tsx": { by: ["getImportScreen(own)"] },
  "src/app/settings/page.tsx": { by: ["getInviteSettings"] },
  "src/app/shopping/page.tsx": { by: ["shoppingTab"] },
  // Signed in, it redirects before rendering anything; signed out there is no recipient.
  "src/app/sign-in/page.tsx": { exempt: "Signed-out only: a signed-in viewer is redirected away." },
  "src/app/demo/page.tsx": {
    exempt:
      "Public demo (DER-107): a made-up family from the bundle, claims in React state only; " +
      "reads no session or data (src/demo/imports.test.ts).",
  },
  "src/app/api/auth/[...nextauth]/route.ts#GET": { exempt: AUTH },
  "src/app/api/auth/[...nextauth]/route.ts#POST": { exempt: AUTH },
  "src/app/api/health/route.ts#GET": { by: ["GET /api/health"] },
  "src/app/api/viewer/route.ts#GET": { by: ["GET /api/viewer"] },
  "src/app/dev/layout.tsx": { exempt: DEV_UI },
  "src/app/dev/img/[name]/route.ts#GET": { exempt: DEV_UI },
  "src/app/dev/ui/page.tsx": { exempt: DEV_UI },
  "src/app/dev/ui/import/page.tsx": { exempt: DEV_UI },
  "src/app/dev/ui/list/page.tsx": { exempt: DEV_UI },
  "src/app/dev/ui/owner/page.tsx": { exempt: DEV_UI },
  "src/app/test/my-claims/page.tsx": { exempt: TEST_ONLY },
  "src/app/test/seed-family/route.ts#GET": { exempt: TEST_ONLY },
  "src/app/test/seed-family/route.ts#POST": { exempt: TEST_ONLY },
  "src/app/test/seed-list/page.tsx": { exempt: TEST_ONLY },
  "src/account/actions.ts#renameSelfAction": { by: ["renameSelfAction(same name)"] },
  "src/auth/actions.ts#signInWithGoogle": { exempt: AUTH },
  "src/auth/actions.ts#signInAsTestUser": { exempt: AUTH },
  "src/auth/actions.ts#signOutToSignIn": { exempt: AUTH },
  "src/claims/actions.ts#claimItem": { by: ["claimItem(own wish)"] },
  "src/claims/actions.ts#unclaimItem": { by: ["unclaimItem(own wish, guess)"] },
  "src/claims/actions.ts#setBought": { by: ["setBought(own wish, guess)"] },
  "src/claims/actions.ts#setChipIn": { by: ["setChipIn(own wish, guess)"] },
  "src/claims/actions.ts#chipIn": { by: ["chipIn(own wish, guess)"] },
  "src/claims/actions.ts#leaveChipIn": { by: ["leaveChipIn(own wish, guess)"] },
  "src/drafts/actions.ts#importLinks": { by: ["importLinks(no links)"] },
  "src/drafts/actions.ts#lookUpDrafts": { by: ["lookUpDrafts(guess)"] },
  "src/drafts/actions.ts#approveDraft": { by: ["approveDraft(guess)"] },
  "src/drafts/actions.ts#discardDraft": { by: ["discardDraft(guess)"] },
  "src/drafts/actions.ts#approveAllDrafts": { by: ["approveAllDrafts(guess)"] },
  "src/family/actions.ts#createFamily": { by: ["createFamily(no name)"] },
  "src/family/actions.ts#joinFamily": { by: ["joinFamily(own invite)"] },
  "src/family/actions.ts#resetInvite": { by: ["resetInvite(guess)"] },
  "src/family/actions.ts#leaveFamilyAction": { by: ["leaveFamilyAction(guess)"] },
  "src/family/actions.ts#removeMemberAction": { by: ["removeMemberAction(guess)"] },
  "src/items/actions.ts#saveItem": { by: ["saveItem(own wish)"] },
  "src/items/actions.ts#removeItem": { by: ["removeItem(guess)"] },
  "src/kids/actions.ts#addKidAction": { by: ["addKidAction(no name)"] },
  "src/kids/actions.ts#renameKidAction": { by: ["renameKidAction(maya, same name)"] },
  "src/kids/actions.ts#removeKidAction": { by: ["removeKidAction(guess)"] },
  "src/links/actions.ts#previewLink": { by: ["previewLink(loopback)"] },
  "src/lists/testSeedAction.ts#seedListAction": { exempt: TEST_ONLY },
  "src/off-list/actions.ts#saveOffListGift": {
    by: ["saveOffListGift(edit guess)", "saveOffListGift(for self)"],
  },
  "src/off-list/actions.ts#removeOffListGift": { by: ["removeOffListGift(guess)"] },
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** Every source file under `root`/src that isn't a test: .ts, .tsx, .js and .jsx alike. */
function sourcesUnder(root: string): string[] {
  return files(join(root, "src")).filter(
    (path) => /\.[jt]sx?$/.test(path) && !/\.test\.[jt]sx?$/.test(path),
  );
}

describe("every page, route and server action", () => {
  const ROOT = join(import.meta.dirname, "..", "..");

  const ACTION_FILE = /^\s*["']use server["']/;
  // Next serves page, layout and route files with any of its default page extensions.
  const APP_FILE = /^(page|layout|route)\.[jt]sx?$/;
  const HTTP_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"]);

  /**
   * The names `path` exports at run time, as the TypeScript parser reads them: declarations,
   * destructured consts, `export { a as b }`, re-exports and `export default`. `export *` is "*",
   * since its names can't be listed from here. Types aren't exported at run time.
   */
  function exportsOf(path: string): string[] {
    const kind = /x$/.test(path)
      ? ts.ScriptKind.TSX
      : /js$/.test(path)
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
    const file = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      false,
      kind,
    );
    const names: string[] = [];
    const bound = (name: ts.BindingName) => {
      if (ts.isIdentifier(name)) names.push(name.text);
      else
        for (const element of name.elements)
          if (!ts.isOmittedExpression(element)) bound(element.name);
    };
    for (const statement of file.statements) {
      if (ts.isExportAssignment(statement)) names.push("default");
      else if (ts.isExportDeclaration(statement)) {
        if (statement.isTypeOnly) continue;
        const clause = statement.exportClause;
        if (!clause) names.push("*");
        else if (ts.isNamespaceExport(clause)) names.push(clause.name.text);
        else
          for (const element of clause.elements)
            if (!element.isTypeOnly) names.push(element.name.text);
      } else if (ts.canHaveModifiers(statement)) {
        const modifiers = ts.getModifiers(statement) ?? [];
        if (!modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
        if (modifiers.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue;
        if (modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) names.push("default");
        else if (ts.isVariableStatement(statement)) {
          for (const declaration of statement.declarationList.declarations) bound(declaration.name);
        } else if (
          (ts.isFunctionDeclaration(statement) ||
            ts.isClassDeclaration(statement) ||
            ts.isEnumDeclaration(statement)) &&
          statement.name
        ) {
          names.push(statement.name.text);
        }
      }
    }
    return names;
  }

  /**
   * Every page and layout under `root`/src/app, each route handler by the HTTP methods its file
   * exports (a new method on an old route is a new surface), and every server action.
   */
  function enumerated(root = ROOT): string[] {
    const rel = (path: string) => relative(root, path).replaceAll("\\", "/");
    const src = sourcesUnder(root);
    const app = src
      .filter((path) => /[\\/]src[\\/]app[\\/]/.test(path))
      .filter((path) => APP_FILE.test(path.split(/[\\/]/).pop()!));
    const pages = app.filter((path) => !/[\\/]route\.[jt]sx?$/.test(path)).map(rel);
    const routes = app
      .filter((path) => /[\\/]route\.[jt]sx?$/.test(path))
      .flatMap((path) =>
        exportsOf(path)
          .filter((name) => HTTP_METHODS.has(name) || name === "*")
          .map((method) => `${rel(path)}#${method}`),
      );
    const actions = src
      .filter((path) => ACTION_FILE.test(readFileSync(path, "utf8")))
      .flatMap((path) => exportsOf(path).map((name) => `${rel(path)}#${name}`));
    return [...pages, ...routes, ...actions].sort();
  }
  const SRC = sourcesUnder(ROOT);
  const rel = (path: string) => relative(ROOT, path).replaceAll("\\", "/");

  /** `file`'s source and that of every module it imports by a relative path, transitively. */
  function reached(file: string, seen = new Set<string>()): string {
    if (seen.has(file)) return "";
    seen.add(file);
    const source = readFileSync(file, "utf8");
    const imports = [...source.matchAll(/from "(\.{1,2}\/[^"]+)"/g)]
      .map(([, spec]) => resolve(dirname(file), spec))
      .map((base) => [".tsx", ".ts", ".jsx", ".js"].map((ext) => base + ext).find(existsSync))
      .filter((path): path is string => path !== undefined);
    return [source, ...imports.map((path) => reached(path, seen))].join("\n");
  }

  const probe = { ann: {}, maya: {}, wish: "", guess: "", invite: "" } as Probe;
  const called = Object.keys(surfaceTable(probe));

  it("lists each one, so a new one fails here until it is compared or exempted", () => {
    expect(Object.keys(CODE).sort()).toEqual(enumerated());
  });

  it("finds every way Next serves a page or a route, and every way a file exports an action", () => {
    const root = mkdtempSync(join(tmpdir(), "surfaces-"));
    const put = (path: string, code: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), code);
    };
    try {
      put("src/app/a/page.jsx", "export default function A() { return null; }");
      put("src/app/b/layout.js", "export default function B({ children }) { return children; }");
      put("src/app/c/page.ts", "export default function C() { return null; }");
      put("src/app/c/page.test.tsx", "export default function T() { return null; }");
      put(
        "src/app/api/x/route.ts",
        'export async function GET() {}\nexport const POST = handler;\nexport const dynamic = "force-dynamic";',
      );
      put("src/app/api/y/route.js", "export const { GET, POST } = handlers;");
      put(
        "src/app/api/z/route.tsx",
        "async function PUT() {}\nconst helper = PUT;\nexport { PUT, helper as DELETE };",
      );
      put(
        "src/act/one.ts",
        [
          '"use server";',
          "async function hidden() {}",
          "export { hidden };",
          'export { renamed as visible } from "./two";',
          'export { other } from "./three";',
          "export default async function main() {}",
          "export type T = string;",
        ].join("\n"),
      );
      put("src/act/star.js", '"use server";\nexport * from "./x";');
      put(
        "src/act/four.ts",
        "'use server'\nexport const { a, b: c } = x;\nexport async function d() {}",
      );
      put("src/act/five.test.ts", '"use server";\nexport async function z() {}');
      expect(enumerated(root)).toEqual(
        [
          "src/act/four.ts#a",
          "src/act/four.ts#c",
          "src/act/four.ts#d",
          "src/act/one.ts#default",
          "src/act/one.ts#hidden",
          "src/act/one.ts#other",
          "src/act/one.ts#visible",
          "src/act/star.js#*",
          "src/app/a/page.jsx",
          "src/app/api/x/route.ts#GET",
          "src/app/api/x/route.ts#POST",
          "src/app/api/y/route.js#GET",
          "src/app/api/y/route.js#POST",
          "src/app/api/z/route.tsx#DELETE",
          "src/app/api/z/route.tsx#PUT",
          "src/app/b/layout.js",
          "src/app/c/page.ts",
        ].sort(),
      );
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  it("declares server actions only at the top of a file", () => {
    const inline = SRC.filter((path) => {
      const source = readFileSync(path, "utf8");
      return /["']use server["']/.test(source) && !ACTION_FILE.test(source);
    });
    expect(inline.map(rel)).toEqual([]);
  });

  it.each(Object.entries(CODE))("%s is compared for the recipient, or exempt", (unit, entry) => {
    if ("exempt" in entry) {
      expect(entry.exempt.length).toBeGreaterThan(20);
      return;
    }
    expect(entry.by.length).toBeGreaterThan(0);
    for (const name of entry.by) {
      expect(called, name).toContain(name);
      const [file, exported] = unit.split("#");
      if (/\/route\.[jt]sx?$/.test(file)) {
        // The call is that method of the route.
        const path = file.replace(/^src\/app/, "").replace(/\/route\.[jt]sx?$/, "");
        expect(name).toBe(`${exported} ${path}`);
      } else if (exported) {
        // The call is the action itself.
        expect(name.match(/^\w+/)?.[0], name).toBe(exported);
      } else {
        // The page, or a module it imports, calls the loader.
        const loader = name.match(/^\w+/)![0];
        expect(reached(join(ROOT, file)), `${file} → ${loader}`).toMatch(
          new RegExp(`\\b${loader}\\(`),
        );
      }
    }
  });
});

describe("the only path to off-list gifts", () => {
  const ROOT = join(import.meta.dirname, "..", "..");

  // The same listing the surface inventory reads, so a .js or .jsx caller is seen too.
  function using(pattern: RegExp): string[] {
    return sourcesUnder(ROOT)
      .filter((path) => pattern.test(readFileSync(path, "utf8")))
      .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
      .sort();
  }

  it("reads them only for the member page and the shopping tab, through their own loaders", () => {
    // The table itself is under an ESLint import ban outside src/db and src/off-list.
    expect(using(/@\/db\/off-list-gifts|\.\/off-list-gifts/)).toEqual([
      "src/lists/listView.ts",
      "src/off-list/shopping.ts",
    ]);
    // The member page: getGiverList, which only its loader calls.
    expect(using(/\bgetGiverList\(/)).toEqual(["src/lists/listView.ts", "src/lists/queries.ts"]);
    expect(using(/\bgetMemberList\(/)).toEqual([
      "src/app/members/[memberId]/page.tsx",
      "src/lists/queries.ts",
    ]);
    // The shopping tab (DER-105): offListGiftsIGave, which only its loader calls; the family
    // home's shopping list (getHome) is claims only.
    expect(using(/\b(offListGiftsIGave|withOffListGifts)\(/)).toEqual([
      "src/claims/queries.ts",
      "src/off-list/shopping.ts",
    ]);
    expect(using(/\bgetMyShoppingList\b/)).toEqual(["src/app/tabData.ts", "src/claims/queries.ts"]);
    expect(using(/\bshoppingTab\b/)).toEqual(["src/app/shopping/page.tsx", "src/app/tabData.ts"]);
    expect(using(/\boffList\b/)).toEqual([
      "src/app/members/[memberId]/page.tsx",
      "src/app/shopping/page.tsx",
      "src/lists/listView.ts",
      "src/off-list/shopping.ts",
    ]);
  });

  // The ESLint ban sees imports of the table, not raw SQL. So no code outside these may name the
  // table, in SQL (`off_list_gifts`) or as the schema's export (`offListGifts`).
  const MAY_NAME_THE_TABLE = /^(src\/db\/|src\/off-list\/|drizzle\/)|\.test\.[cm]?[jt]sx?$|^e2e\//;
  // Names the export only to ban importing it.
  const EXEMPT = ["eslint.config.mjs"];
  const SKIP = new Set(["node_modules", "docs", "mockups", "public", "test-results"]);

  function codeFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return name.startsWith(".") || SKIP.has(name) ? [] : codeFiles(path);
      }
      return /\.([cm]?[jt]sx?|sql)$/.test(name) ? [path] : [];
    });
  }

  /** What a file runs, not what its comments say: its identifiers, strings and templates. */
  function words(path: string): string[] {
    const source = readFileSync(path, "utf8");
    if (path.endsWith(".sql")) return [source];
    const kind = /x$/.test(path)
      ? ts.ScriptKind.TSX
      : /\.[cm]?js$/.test(path)
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, kind);
    const out: string[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isIdentifier(node) ||
        ts.isPrivateIdentifier(node) ||
        ts.isStringLiteralLike(node) ||
        ts.isTemplateLiteralToken(node) ||
        ts.isRegularExpressionLiteral(node) ||
        ts.isJsxText(node)
      ) {
        out.push(node.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    return out;
  }

  function namesTheTable(path: string): boolean {
    return words(path).some(
      (word) => word.toLowerCase().includes("off_list_gifts") || /\boffListGifts\b/.test(word),
    );
  }

  it("names the table only in src/db, src/off-list, drizzle/ and tests", () => {
    const naming = codeFiles(ROOT)
      .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
      .filter((path) => !MAY_NAME_THE_TABLE.test(path) && !EXEMPT.includes(path))
      .filter((path) => namesTheTable(join(ROOT, path)));
    expect(naming).toEqual([]);
  });

  it("finds the table however code names it, and never in a comment", () => {
    const probe = (code: string, ext = "ts") => {
      const dir = mkdtempSync(join(tmpdir(), "off-list-scan-"));
      const path = join(dir, `probe.${ext}`);
      writeFileSync(path, code);
      try {
        return namesTheTable(path);
      } finally {
        rmSync(dir, { recursive: true });
      }
    };
    expect(probe("db.execute(sql`select * from off_list_gifts`);")).toBe(true);
    expect(probe("const t = `delete from ${schema}.off_list_gifts where id = ${id}`;")).toBe(true);
    expect(probe('await client.query("SELECT title FROM off_list_gifts");', "mjs")).toBe(true);
    // SQL doesn't care about case.
    expect(probe('await client.query("SELECT title FROM OFF_LIST_GIFTS");', "mjs")).toBe(true);
    expect(probe("db.execute(sql`delete from public.Off_List_Gifts`);")).toBe(true);
    expect(probe("const { offListGifts } = schema;")).toBe(true);
    expect(probe('const rows = schema["offListGifts"];')).toBe(true);
    expect(probe("export const x = <p>{schema.offListGifts.title}</p>;", "tsx")).toBe(true);
    expect(probe("// off_list_gifts\n/* offListGifts */ const offListGiftsVisibleTo = 1;")).toBe(
      false,
    );
    // The ESLint rule itself is the one exemption, and it does name the export.
    expect(namesTheTable(join(ROOT, "eslint.config.mjs"))).toBe(true);
  });
});
