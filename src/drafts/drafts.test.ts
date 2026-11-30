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
import type { MemberId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import {
  items,
  linkImportCounters,
  lists,
  members,
  sessions,
  users,
  wishDrafts,
} from "@/db/schema";
import { createFamily, joinFamily } from "@/family/actions";
import { getInviteSettings, getMyFamily } from "@/family/queries";
import { getMyListEditor } from "@/items/editor";
import { LINK_TOO_LONG, NOTE_MAX, type ItemFormValues } from "@/items/input";
import { addKidAction, removeKidAction } from "@/kids/actions";
import { getKidsIManage } from "@/kids/queries";
import { previewLink } from "@/links/actions";
import { LINK_IMPORT_LIMIT } from "@/links/rate-limit";
import { approveAllDrafts, approveDraft, discardDraft, importLinks, lookUpDrafts } from "./actions";
import { DRAFTS_MAX } from "./limits";
import { getImportScreen } from "./queries";

// Bulk import (#59) as requests reach it: only the session cookie is faked (as in src/items), every
// query goes to a fresh PGlite database, and the page fetch is replaced (the fetcher's guards, on
// this path too, are in ./drafts.fetch.test.ts).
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

const previewUrl = vi.fn();
vi.mock("@/links/preview", () => ({ previewUrl: (...args: unknown[]) => previewUrl(...args) }));

vi.stubEnv("AUTH_SECRET", "unit-test-only-not-a-secret");
vi.stubEnv("AUTH_TEST_MODE", "");

const SHOP = "https://shop.example.test";
const PAGES: Record<string, { title: string; priceCents: number; imageUrl: string }> = {
  [`${SHOP}/mug`]: { title: "Trail mug", priceCents: 2499, imageUrl: `${SHOP}/mug.jpg` },
  [`${SHOP}/kite`]: { title: "Delta kite", priceCents: 4000, imageUrl: `${SHOP}/kite.jpg` },
  [`${SHOP}/lamp`]: { title: "Desk lamp", priceCents: 3500, imageUrl: `${SHOP}/lamp.jpg` },
};
const NOISE = `Ideas for Christmas!
- the mug ${SHOP}/mug, in blue
- (${SHOP}/kite) for the beach
- https://SHOP.example.test/mug is the same mug; also ${SHOP}/lamp.
- ask Gran about socks`;

let db: PgliteDb;
beforeAll(async () => {
  db = (await getDb()) as PgliteDb;
});
afterAll(async () => {
  await db.$client.close();
});
beforeEach(() => {
  requestCookie = "";
  previewUrl.mockReset();
  previewUrl.mockImplementation(async (url: string) => PAGES[url] ?? {});
});

type Outcome = { redirect: string } | { status: number } | { value: unknown };

async function outcome(run: Promise<unknown> | (() => Promise<unknown>)): Promise<Outcome> {
  try {
    return { value: await (typeof run === "function" ? run() : run) };
  } catch (error) {
    if (isRedirectError(error)) return { redirect: getURLFromRedirectError(error) };
    if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
    throw error;
  }
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

type Person = { userId: string };

async function signInAs(who: Person) {
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: who.userId, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
}

async function person(name: string): Promise<Person> {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test` })
    .returning();
  const who = { userId: user.id };
  await signInAs(who);
  return who;
}

/** A signed-in member of a new family (left signed in), and the invite token. */
async function founder(name: string) {
  const who = await person(name);
  await createFamily({}, form({ name: `${name}'s family` })).catch(() => {});
  const { token } = await getInviteSettings((await getMyFamily())!.id);
  return { who, token: token! };
}

async function joiner(name: string, token: string) {
  const who = await person(name);
  await joinFamily(form({ token })).catch(() => {});
  return who;
}

async function addKid(name: string): Promise<MemberId> {
  await addKidAction({ status: "idle" }, form({ name }));
  const kids = await getKidsIManage();
  return kids[kids.length - 1].id;
}

async function drafts(kidId: MemberId | null = null) {
  return (await getImportScreen(kidId)).drafts;
}

/** Looks every waiting draft up, as the import screen does: a few per call. */
async function lookUpAll(kidId: MemberId | null = null) {
  for (;;) {
    const waiting = (await drafts(kidId)).filter((d) => d.lookup === "pending");
    if (waiting.length === 0) return;
    await lookUpDrafts({ kidId, ids: waiting.slice(0, 3).map((d) => d.id) });
  }
}

function values(overrides: Partial<ItemFormValues> = {}): ItemFormValues {
  return { title: "", url: "", price: "", note: "", image: "", priority: false, ...overrides };
}

const VALID = values({ title: "Trail mug", url: `${SHOP}/mug`, price: "24.99" });

async function myWishes() {
  return (await getMyListEditor()).items;
}

describe("importing links", () => {
  it("turns pasted text into one waiting draft per different link, and adds no wish", async () => {
    await founder("Ann");
    expect(await importLinks({ text: NOISE })).toEqual({
      status: "imported",
      added: 3,
      already: 0,
      repeats: 1,
      overLimit: 0,
      unusable: 0,
    });
    expect((await drafts()).map((d) => [d.url, d.lookup, d.title])).toEqual([
      [`${SHOP}/mug`, "pending", null],
      [`${SHOP}/kite`, "pending", null],
      [`${SHOP}/lamp`, "pending", null],
    ]);
    expect(previewUrl).not.toHaveBeenCalled();
    expect(await myWishes()).toEqual([]);
  });

  it("looks each draft up once, a few per call, filling what the page says", async () => {
    await founder("Ann");
    await importLinks({ text: `${NOISE}\n${SHOP}/broken` });
    const ids = (await drafts()).map((d) => d.id);
    await lookUpDrafts({ ids: ids.slice(0, 3) });
    expect(previewUrl).toHaveBeenCalledTimes(3);
    await lookUpDrafts({ ids: ids.slice(3) });
    expect((await drafts()).map((d) => [d.title, d.priceCents, d.imageUrl, d.lookup])).toEqual([
      ["Trail mug", 2499, `${SHOP}/mug.jpg`, "filled"],
      ["Delta kite", 4000, `${SHOP}/kite.jpg`, "filled"],
      ["Desk lamp", 3500, `${SHOP}/lamp.jpg`, "filled"],
      // A failed lookup stays a draft, with just its link.
      [null, null, null, "nothing"],
    ]);
    // Asking again (another tab, a retry) fetches nothing.
    await lookUpDrafts({ ids: ids.slice(0, 3) });
    expect(previewUrl).toHaveBeenCalledTimes(4);
    // Production fetch options: no test-mode exceptions.
    expect(previewUrl).toHaveBeenCalledWith(`${SHOP}/mug`, {});
    // More than a few per call, or something that isn't a draft id, is refused.
    expect(await outcome(lookUpDrafts({ ids }))).toEqual({ status: 404 });
    expect(await outcome(lookUpDrafts({ ids: ["x"] }))).toEqual({ status: 404 });
  });

  it("skips links already on the list or waiting, and says when there's nothing to add", async () => {
    await founder("Ann");
    await importLinks({ text: `${SHOP}/mug` });
    await lookUpAll();
    await approveDraft(
      { status: "idle" },
      form({ draftId: (await drafts())[0].id, ...strings(VALID) }),
    );
    await importLinks({ text: `${SHOP}/kite` });
    expect(await importLinks({ text: NOISE })).toMatchObject({
      status: "imported",
      added: 1,
      already: 2,
    });
    expect(await importLinks({ text: NOISE })).toMatchObject({ status: "imported", added: 0 });
    expect(await importLinks({ text: "no links here" })).toEqual({ status: "empty", unusable: 0 });
    expect((await drafts()).map((d) => d.url)).toEqual([`${SHOP}/kite`, `${SHOP}/lamp`]);
  });

  it(`holds at most ${DRAFTS_MAX} drafts per list`, async () => {
    await founder("Ann");
    const batch = (from: number) =>
      Array.from({ length: 25 }, (_, i) => `${SHOP}/item/${from + i}`).join(" ");
    await importLinks({ text: batch(0) });
    await importLinks({ text: batch(25) });
    expect(await importLinks({ text: `${SHOP}/one-more` })).toEqual({ status: "full", room: 0 });
    await discardDraft({ draftId: (await drafts())[0].id });
    expect(await importLinks({ text: `${SHOP}/a ${SHOP}/b` })).toEqual({ status: "full", room: 1 });
    expect(await importLinks({ text: `${SHOP}/a` })).toMatchObject({ added: 1 });
  });
});

/** Empties the signed-in member's own drafts straight in the database, to make room quickly. */
async function clearDrafts() {
  const [mine] = await db
    .select({ id: lists.id })
    .from(lists)
    .innerJoin(members, eq(members.id, lists.memberId))
    .innerJoin(sessions, eq(sessions.userId, members.userId))
    .where(eq(sessions.sessionToken, requestCookie.split("=")[1]));
  await db.delete(wishDrafts).where(eq(wishDrafts.listId, mine.id));
}

describe("the import rate limit", { timeout: 30_000 }, () => {
  const batch = (n: number) =>
    Array.from({ length: 25 }, (_, i) => `${SHOP}/batch${n}/${i}`).join("\n");

  it("charges a batch whole when it starts, so every draft in it gets looked up", async () => {
    const { who } = await founder("Ann");
    for (let n = 0; n < LINK_IMPORT_LIMIT.limit / 25; n++) {
      expect(await importLinks({ text: batch(n) })).toMatchObject({ added: 25 });
      // Lookups charge nothing more: all 25 are looked up, whatever the limit has left.
      await lookUpAll();
      expect((await drafts()).filter((d) => d.lookup === "pending")).toEqual([]);
      await clearDrafts();
    }
    expect(previewUrl).toHaveBeenCalledTimes(LINK_IMPORT_LIMIT.limit);

    // The next batch is refused whole: nothing added, nothing looked up, nothing charged.
    expect(await importLinks({ text: batch(99) })).toEqual({
      status: "limited",
      left: 0,
      retryInMinutes: 60,
    });
    expect(await drafts()).toEqual([]);
    expect(previewUrl).toHaveBeenCalledTimes(LINK_IMPORT_LIMIT.limit);
    const [counter] = await db
      .select()
      .from(linkImportCounters)
      .where(eq(linkImportCounters.userId, who.userId));
    expect(counter.hits).toBe(LINK_IMPORT_LIMIT.limit);
  });

  it("says how many would fit, and a smaller batch goes through", async () => {
    await founder("Ann");
    // 75 used of 100 (discarding as we go: a list holds 50 drafts at most).
    for (let n = 0; n < 3; n++) {
      expect(await importLinks({ text: batch(n) })).toMatchObject({ added: 25 });
      await clearDrafts();
    }
    const ten = Array.from({ length: 10 }, (_, i) => `${SHOP}/small/${i}`);
    await importLinks({ text: ten.join(" ") });
    expect(await importLinks({ text: batch(7) })).toMatchObject({ status: "limited", left: 15 });
    expect(await importLinks({ text: batch(7).split("\n").slice(0, 15).join(" ") })).toMatchObject({
      status: "imported",
      added: 15,
    });
  });

  it("leaves single-link autofill alone", async () => {
    await founder("Ann");
    for (let n = 0; n < 4; n++) {
      await importLinks({ text: batch(n) });
      await clearDrafts();
    }
    expect(await importLinks({ text: batch(9) })).toMatchObject({ status: "limited" });
    expect(await previewLink(`${SHOP}/mug`)).toEqual(PAGES[`${SHOP}/mug`]);
  });
});

/** ItemFormValues as the form posts them: the checkbox only when ticked. */
function strings({ priority, ...text }: ItemFormValues): Record<string, string> {
  return priority ? { ...text, priority: "on" } : text;
}

describe("approving and discarding drafts", () => {
  it("approves one draft with the single-wish editor's fields, note and top wish included", async () => {
    await founder("Ann");
    await importLinks({ text: NOISE });
    await lookUpAll();
    const [mug, kite] = await drafts();
    const approve = values({
      title: "Trail mug, blue",
      url: mug.url,
      price: "24.99",
      note: "The blue one",
      image: mug.imageUrl!,
      priority: true,
    });
    expect(
      await approveDraft({ status: "idle" }, form({ draftId: mug.id, ...strings(approve) })),
    ).toEqual({ status: "saved" });
    expect(await myWishes()).toEqual([
      {
        id: expect.any(String),
        title: "Trail mug, blue",
        url: `${SHOP}/mug`,
        priceCents: 2499,
        note: "The blue one",
        imageUrl: `${SHOP}/mug.jpg`,
        priority: true,
      },
    ]);
    // The draft is gone; approving it again is a 404 and adds nothing.
    expect((await drafts()).map((d) => d.id)).toEqual([kite.id, expect.any(String)]);
    expect(
      await outcome(
        approveDraft({ status: "idle" }, form({ draftId: mug.id, ...strings(approve) })),
      ),
    ).toEqual({ status: 404 });
    expect(await myWishes()).toHaveLength(1);

    await discardDraft({ draftId: kite.id });
    expect((await drafts()).map((d) => d.url)).toEqual([`${SHOP}/lamp`]);
    expect(await myWishes()).toHaveLength(1);
  });

  it("checks a draft like any wish: bad fields come back with messages, and it stays", async () => {
    await founder("Ann");
    await importLinks({ text: `${SHOP}/unknown` });
    await lookUpAll();
    const [draft] = await drafts();
    const bad = values({ url: "javascript:alert(1)", price: "-5", image: "data:x" });
    expect(
      await approveDraft({ status: "idle" }, form({ draftId: draft.id, ...strings(bad) })),
    ).toEqual({
      status: "invalid",
      errors: {
        title: "Say what it is.",
        url: "Paste a web link that starts with https://",
        price: "Price can't be negative.",
        image: "Paste an image link that starts with https://",
      },
      values: bad,
    });
    // A wish may have no link (#90), but a draft is its link: clearing it keeps the draft back.
    const unlinked = values({ title: "Trail mug", url: "  " });
    expect(
      await approveDraft({ status: "idle" }, form({ draftId: draft.id, ...strings(unlinked) })),
    ).toEqual({
      status: "invalid",
      errors: { url: "Paste a link to the product." },
      values: unlinked,
    });
    expect(await drafts()).toHaveLength(1);
    expect(await myWishes()).toEqual([]);
  });

  it("approves every valid draft in one go, in paste order; invalid ones stay with their messages", async () => {
    await founder("Ann");
    await importLinks({ text: NOISE });
    await lookUpAll();
    const [mug, kite, lamp] = await drafts();
    const result = await approveAllDrafts({
      drafts: [
        { draftId: mug.id, values: values({ title: "Trail mug", url: mug.url, price: "24.99" }) },
        { draftId: kite.id, values: values({ title: "", url: kite.url }) },
        {
          draftId: lamp.id,
          values: values({ title: "Desk lamp", url: lamp.url, note: "Warm white", priority: true }),
        },
      ],
    });
    expect(result).toEqual({
      approved: 2,
      invalid: {
        [kite.id]: { errors: { title: "Say what it is." }, values: values({ url: kite.url }) },
      },
    });
    // Top wishes first, then paste order.
    expect((await myWishes()).map((w) => [w.title, w.note, w.priority])).toEqual([
      ["Desk lamp", "Warm white", true],
      ["Trail mug", null, false],
    ]);
    expect((await drafts()).map((d) => d.id)).toEqual([kite.id]);

    // A draft already approved (another tab) is skipped, never added twice.
    expect(
      await approveAllDrafts({
        drafts: [
          { draftId: mug.id, values: values({ title: "Again", url: mug.url }) },
          { draftId: kite.id, values: values({ title: "Delta kite", url: kite.url }) },
        ],
      }),
    ).toEqual({ approved: 1, invalid: {} });
    expect((await myWishes()).map((w) => w.title)).toEqual([
      "Desk lamp",
      "Trail mug",
      "Delta kite",
    ]);
  });

  it("saves the valid drafts when another has a field far too long, and keeps that one back", async () => {
    await founder("Ann");
    await importLinks({ text: NOISE });
    await lookUpAll();
    const [mug, kite, lamp] = await drafts();
    // A pasted tracking link, and a note, both well past anything a wish can hold.
    const tracking = `${kite.url}?utm=${"x".repeat(6_000)}`;
    const longNote = "n".repeat(6_000);
    const result = await outcome(
      approveAllDrafts({
        drafts: [
          { draftId: mug.id, values: values({ title: "Trail mug", url: mug.url }) },
          { draftId: kite.id, values: values({ title: "Delta kite", url: tracking }) },
          {
            draftId: lamp.id,
            values: values({ title: "Desk lamp", url: lamp.url, note: longNote }),
          },
        ],
      }),
    );
    expect(result).toEqual({
      value: {
        approved: 1,
        invalid: {
          [kite.id]: {
            errors: { url: LINK_TOO_LONG },
            values: values({ title: "Delta kite", url: tracking }),
          },
          [lamp.id]: {
            errors: { note: `Use ${NOTE_MAX} characters or fewer.` },
            values: values({ title: "Desk lamp", url: lamp.url, note: longNote }),
          },
        },
      },
    });
    expect((await myWishes()).map((w) => w.title)).toEqual(["Trail mug"]);
    expect((await drafts()).map((d) => d.id)).toEqual([kite.id, lamp.id]);
  });
});

describe("whose drafts", () => {
  it("a kid's manager imports, looks up and approves onto the kid's list", async () => {
    await founder("Ann");
    const robin = await addKid("Robin");
    expect(await importLinks({ kidId: robin, text: NOISE })).toMatchObject({ added: 3 });
    // Ann's own list has no drafts; Robin's has three.
    expect(await drafts()).toEqual([]);
    await lookUpAll(robin);
    const [mug] = await drafts(robin);
    expect(mug.title).toBe("Trail mug");
    expect(
      await approveDraft(
        { status: "idle" },
        form({ kidId: robin, draftId: mug.id, ...strings(VALID) }),
      ),
    ).toEqual({ status: "saved" });
    const robinsWishes = await db
      .select({ title: items.title })
      .from(items)
      .where(eq(items.ownerMemberId, robin));
    expect(robinsWishes).toEqual([{ title: "Trail mug" }]);
    expect(await myWishes()).toEqual([]);
  });

  it("anyone who can't edit the list gets a 404, and nothing changes", async () => {
    const { token } = await founder("Ann");
    const robin = await addKid("Robin");
    await importLinks({ kidId: robin, text: NOISE });
    const [draft] = await drafts(robin);
    const before = await db.select().from(wishDrafts);

    const ben = await joiner("Ben", token);
    const { who: zoe } = await founder("Zoe");
    for (const intruder of [ben, zoe]) {
      await signInAs(intruder);
      // Each attempt starts only when it's awaited, so none rejects with nothing listening.
      for (const attempt of [
        () => importLinks({ kidId: robin, text: `${SHOP}/sneaky` }),
        () => lookUpDrafts({ kidId: robin, ids: [draft.id] }),
        () =>
          approveDraft(
            { status: "idle" },
            form({ kidId: robin, draftId: draft.id, ...strings(VALID) }),
          ),
        () => discardDraft({ kidId: robin, draftId: draft.id }),
        () => approveAllDrafts({ kidId: robin, drafts: [{ draftId: draft.id, values: VALID }] }),
        () => getImportScreen(robin),
      ]) {
        expect(await outcome(attempt)).toEqual({ status: 404 });
      }
      // Naming the draft from their own list doesn't reach it either.
      expect(await outcome(discardDraft({ draftId: draft.id }))).toEqual({ status: 404 });
      expect(
        await outcome(
          approveDraft({ status: "idle" }, form({ draftId: draft.id, ...strings(VALID) })),
        ),
      ).toEqual({ status: 404 });
      expect(await approveAllDrafts({ drafts: [{ draftId: draft.id, values: VALID }] })).toEqual({
        approved: 0,
        invalid: {},
      });
      await lookUpDrafts({ ids: [draft.id] });
    }
    expect(await db.select().from(wishDrafts)).toEqual(before);
    expect(previewUrl).not.toHaveBeenCalled();
    expect(await db.select().from(items).where(eq(items.ownerMemberId, robin))).toEqual([]);
  });

  it("signed out goes to sign-in and back to the import screen", async () => {
    await founder("Ann");
    const robin = await addKid("Robin");
    requestCookie = "";
    const before = await db.select().from(wishDrafts);
    expect(await outcome(importLinks({ text: NOISE }))).toEqual({
      redirect: "/sign-in?callbackUrl=%2Fmy-list%2Fimport",
    });
    expect(await outcome(importLinks({ kidId: robin, text: NOISE }))).toEqual({
      redirect: `/sign-in?callbackUrl=%2Fmembers%2F${robin}%2Fimport`,
    });
    expect(await db.select().from(wishDrafts)).toEqual(before);
  });

  it("a kid id that isn't one is a 404, and your own id is your own import screen", async () => {
    const { who } = await founder("Ann");
    expect(await outcome(importLinks({ kidId: "not-an-id", text: NOISE }))).toEqual({
      status: 404,
    });
    expect(await outcome(importLinks({ kidId: randomUUID(), text: NOISE }))).toEqual({
      status: 404,
    });
    const [me] = await db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.userId, who.userId));
    expect(await outcome(importLinks({ kidId: me.id, text: NOISE }))).toEqual({
      redirect: "/my-list/import",
    });
  });
});

describe("drafts and the list", () => {
  it("drafts go with the kid's list", async () => {
    await founder("Ann");
    const robin = await addKid("Robin");
    await importLinks({ kidId: robin, text: NOISE });
    const [list] = await db.select({ id: lists.id }).from(lists).where(eq(lists.memberId, robin));
    const robinsDrafts = () => db.select().from(wishDrafts).where(eq(wishDrafts.listId, list.id));
    expect(await robinsDrafts()).toHaveLength(3);
    await removeKidAction(form({ kidId: robin }));
    expect(await robinsDrafts()).toEqual([]);
  });

  it("the import counter goes with its user", async () => {
    // Ben, not the family's creator: deleting the creator's user is refused until creatorship
    // moves (families_creator_fk, #50).
    const { token } = await founder("Ann");
    const who = await joiner("Ben", token);
    await importLinks({ text: NOISE });
    const counter = () =>
      db.select().from(linkImportCounters).where(eq(linkImportCounters.userId, who.userId));
    expect(await counter()).toHaveLength(1);
    await db.delete(users).where(eq(users.id, who.userId));
    expect(await counter()).toEqual([]);
  });
});
