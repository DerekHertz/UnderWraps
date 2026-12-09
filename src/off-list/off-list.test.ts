import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdultMember } from "@/auth/current";
import { getDb } from "@/db";
import type { MemberId, OffListGiftId } from "@/db/ids";
import type { PgliteDb } from "@/db/pglite";
import { members, offListGifts, sessions } from "@/db/schema";
import { addAdult, addKid, createFamily, type TestMember } from "@/db/test-fixtures";
import * as actions from "./actions";
import { offListInput } from "./input";
import { addOffListGift, deleteOffListGift, updateOffListGift } from "./store";

// Recording, editing and deleting gifts bought off someone's list (DER-90) on a fresh PGlite
// database (fake people only): the rules in ./store.ts, and the server actions driven the way a
// request does, with only the session cookie faked.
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
const input = (title: string, more: { url?: string; note?: string } = {}) =>
  offListInput.parse({ title, url: more.url ?? "", note: more.note ?? "" });

async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  const ben = await addAdult(db, familyId, "Ben Okafor");
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  const maya = await addKid(db, familyId, [ann.id], "Maya");
  return { familyId, ann, ben, cal, maya };
}

async function giftsFor(recipient: TestMember) {
  return db
    .select({
      id: offListGifts.id,
      giverMemberId: offListGifts.giverMemberId,
      title: offListGifts.title,
      note: offListGifts.note,
      url: offListGifts.url,
    })
    .from(offListGifts)
    .where(eq(offListGifts.recipientMemberId, recipient.id))
    .orderBy(offListGifts.createdAt);
}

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

type Outcome = { status: number } | { value: unknown };

async function outcome(run: Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await run };
  } catch (error) {
    if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
    throw error;
  }
}

const NOT_FOUND = { status: 404 };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe("off-list gift store", () => {
  it("anyone in the family but the recipient records one, a kid's manager included", async () => {
    const { ann, ben, maya } = await whitfields();

    expect(await addOffListGift(db, adult(ben), ann.id, input("Scarf"))).toBe(true);
    expect(await addOffListGift(db, adult(ann), maya.id, input("Kite"))).toBe(true);
    expect(await giftsFor(ann)).toEqual([expect.objectContaining({ giverMemberId: ben.id })]);
    expect(await giftsFor(maya)).toEqual([expect.objectContaining({ giverMemberId: ann.id })]);
  });

  it("nobody records one for themselves, outside their family, or for no one", async () => {
    const { ann } = await whitfields();
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Ozzie Outsider");

    expect(await addOffListGift(db, adult(ann), ann.id, input("Self"))).toBe(false);
    expect(await addOffListGift(db, adult(outsider), ann.id, input("Across"))).toBe(false);
    expect(await addOffListGift(db, adult(ann), randomUUID() as MemberId, input("x"))).toBe(false);
    expect(await giftsFor(ann)).toEqual([]);
  });

  it("only the giver edits or deletes it: not the recipient, a manager or anyone else", async () => {
    const { ann, ben, cal, maya } = await whitfields();
    const outsider = await addAdult(db, await createFamily(db, "Castillo"), "Ozzie Outsider");
    await addOffListGift(db, adult(ben), ann.id, input("Scarf"));
    await addOffListGift(db, adult(ben), maya.id, input("Kite"));
    const [forAnn] = await giftsFor(ann);
    const [forMaya] = await giftsFor(maya);

    for (const who of [ann, cal, outsider]) {
      expect(await updateOffListGift(db, adult(who), forAnn.id, input("Changed"))).toBe(false);
      expect(await deleteOffListGift(db, adult(who), forAnn.id)).toBe(false);
    }
    // Managing Maya doesn't make Ann the giver.
    expect(await updateOffListGift(db, adult(ann), forMaya.id, input("Changed"))).toBe(false);
    expect(await deleteOffListGift(db, adult(ann), forMaya.id)).toBe(false);
    expect(await giftsFor(ann)).toEqual([expect.objectContaining({ title: "Scarf" })]);
    expect(await giftsFor(maya)).toEqual([expect.objectContaining({ title: "Kite" })]);

    const scarf = input("Red scarf", { url: "shop.example.test/red", note: "Wrapped already" });
    expect(await updateOffListGift(db, adult(ben), forAnn.id, scarf)).toBe(true);
    expect(await giftsFor(ann)).toEqual([
      {
        id: forAnn.id,
        giverMemberId: ben.id,
        title: "Red scarf",
        note: "Wrapped already",
        url: "https://shop.example.test/red",
      },
    ]);
    expect(await deleteOffListGift(db, adult(ben), forAnn.id)).toBe(true);
    expect(await giftsFor(ann)).toEqual([]);
    expect(await deleteOffListGift(db, adult(ben), forAnn.id)).toBe(false);
  });

  it("goes with its giver or its recipient", async () => {
    const { ann, ben, cal } = await whitfields();
    await addOffListGift(db, adult(ben), ann.id, input("From Ben"));
    await addOffListGift(db, adult(cal), ann.id, input("From Cal"));
    await addOffListGift(db, adult(ann), ben.id, input("For Ben"));

    await db.delete(members).where(eq(members.id, ben.id));

    expect((await giftsFor(ann)).map((g) => g.title)).toEqual(["From Cal"]);
    expect(
      await db.select().from(offListGifts).where(eq(offListGifts.recipientMemberId, ben.id)),
    ).toEqual([]);
  });
});

describe("off-list gift server actions", () => {
  it("record, edit and remove as the signed-in giver, refreshing the page", async () => {
    const { ann, ben } = await whitfields();
    await signInAs(ben);

    expect(
      await actions.saveOffListGift(
        { status: "idle" },
        form({ recipientId: ann.id, title: " Scarf ", url: "", note: "" }),
      ),
    ).toEqual({ status: "saved" });
    const [gift] = await giftsFor(ann);
    expect(gift).toEqual(expect.objectContaining({ title: "Scarf", note: null, url: null }));
    expect(
      await actions.saveOffListGift(
        { status: "idle" },
        form({ giftId: gift.id, title: "Red scarf", url: "", note: "Gift receipt in the box" }),
      ),
    ).toEqual({ status: "saved" });
    expect(await giftsFor(ann)).toEqual([
      expect.objectContaining({ title: "Red scarf", note: "Gift receipt in the box" }),
    ]);
    expect(await actions.removeOffListGift(form({ giftId: gift.id }))).toBeUndefined();
    expect(await giftsFor(ann)).toEqual([]);
    expect(updateTag).toHaveBeenCalledTimes(3);
  });

  it("bad input answers per field and writes nothing", async () => {
    const { ann, ben } = await whitfields();
    await signInAs(ben);

    const values = { title: "", url: "not a link", note: "x".repeat(501) };
    expect(
      await actions.saveOffListGift({ status: "idle" }, form({ recipientId: ann.id, ...values })),
    ).toEqual({
      status: "invalid",
      errors: {
        title: "Say what you got.",
        url: "Paste a web link that starts with https://",
        note: "Use 500 characters or fewer.",
      },
      values,
    });
    expect(await giftsFor(ann)).toEqual([]);
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("someone else's gift, a malformed id, or signed out is a 404 and changes nothing", async () => {
    const { ann, ben, cal } = await whitfields();
    await addOffListGift(db, adult(ben), ann.id, input("Scarf"));
    const [gift] = await giftsFor(ann);
    const edit = form({ giftId: gift.id, title: "Changed", url: "", note: "" });

    expect(await outcome(actions.saveOffListGift({ status: "idle" }, edit))).toEqual(NOT_FOUND);
    await signInAs(cal);
    expect(await outcome(actions.saveOffListGift({ status: "idle" }, edit))).toEqual(NOT_FOUND);
    expect(await outcome(actions.removeOffListGift(form({ giftId: gift.id })))).toEqual(NOT_FOUND);
    expect(await outcome(actions.removeOffListGift(form({ giftId: "nope" })))).toEqual(NOT_FOUND);
    expect(
      await outcome(
        actions.saveOffListGift(
          { status: "idle" },
          form({ recipientId: "nope", title: "x", url: "", note: "" }),
        ),
      ),
    ).toEqual(NOT_FOUND);
    expect(await giftsFor(ann)).toEqual([expect.objectContaining({ title: "Scarf" })]);
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("the recipient's own requests are 404s that carry nothing, even with the real id", async () => {
    const { ann, ben } = await whitfields();
    await addOffListGift(
      db,
      adult(ben),
      ann.id,
      input("Secret scarf", { url: "https://shop.example.test/secret", note: "Hidden note" }),
    );
    const [gift] = await giftsFor(ann);
    await signInAs(ann);

    const answers = [
      await outcome(
        actions.saveOffListGift(
          { status: "idle" },
          form({ giftId: gift.id, title: "Mine now", url: "", note: "" }),
        ),
      ),
      // Invalid input too: the 404 comes before any word about the fields.
      await outcome(
        actions.saveOffListGift(
          { status: "idle" },
          form({ giftId: gift.id, title: "", url: "", note: "" }),
        ),
      ),
      await outcome(
        actions.saveOffListGift(
          { status: "idle" },
          form({ recipientId: ann.id, title: "For me", url: "", note: "" }),
        ),
      ),
      await outcome(actions.removeOffListGift(form({ giftId: gift.id }))),
      await outcome(actions.removeOffListGift(form({ giftId: randomUUID() as OffListGiftId }))),
    ];

    expect(answers).toEqual(Array(5).fill(NOT_FOUND));
    expect(updateTag).not.toHaveBeenCalled();
    expect(await giftsFor(ann)).toEqual([expect.objectContaining({ title: "Secret scarf" })]);
  });
});
