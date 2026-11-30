// Bulk import's writes (#59) racing a kid's removal and a change to who manages the kid. PGlite has
// a single connection, so this needs a real Postgres server: set TEST_POSTGRES_URL to a role that
// may CREATE DATABASE (CI runs one; see README). Each run migrates a throwaway database and drops it.
//
// The server actions run as they do for a request, on their own connection; only the session is
// faked (getCurrentUser), and getDb() hands each action the connection the test gave it. Each race
// is pinned with a paused query or a held transaction, then waits in pg_stat_activity until the
// other side is blocked. A deadlock (40P01) or any other database error fails the test.
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import type { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/auth/current";
import type { Db } from "@/db/client";
import type { DraftId, ListId, MemberId } from "@/db/ids";
import { families, items, kidManagers, members, users, wishDrafts } from "@/db/schema";
import { addAdult, addKid, createFamily, type TestMember } from "@/db/test-fixtures";
import { createTestDatabase, pauseAfter, waitFor, type TestDatabase } from "@/db/test-postgres";
import { leaveFamily, removeMember } from "@/family/store";
import { removeKid } from "@/kids/store";
import { approveAllDrafts, approveDraft, importLinks, lookUpDrafts } from "./actions";

/** The request each action runs in: its connection and who is signed in. */
const as = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return {
    request: new AsyncLocalStorage<{ db: unknown; user: unknown }>(),
    fallback: undefined as unknown,
  };
});

vi.mock("@/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/db")>()),
  getDb: async () => as.request.getStore()?.db ?? as.fallback,
}));
vi.mock("@/auth/current", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/auth/current")>();
  const user = () => (as.request.getStore()?.user ?? null) as CurrentUser | null;
  return {
    ...real,
    getCurrentUser: async () => user(),
    getCurrentMember: async (familyId: Parameters<typeof real.memberOfUser>[0]) => {
      const me = user();
      return me && real.memberOfUser(familyId, me.id);
    },
  };
});
vi.mock("next/cache", () => ({ updateTag: () => {} }));

/** The page fetch a lookup makes: each link's page comes back when the test calls `respond`. */
const pages = vi.hoisted(() => {
  const waiting: Array<() => void> = [];
  return {
    asked: 0,
    previewUrl: async (url: string) => {
      pages.asked++;
      await new Promise<void>((resolve) => waiting.push(resolve));
      return { title: `Page for ${url.split("/").pop()}`, priceCents: 1000 };
    },
    respond: () => waiting.splice(0).forEach((resolve) => resolve()),
  };
});
vi.mock("@/links/preview", () => ({ previewUrl: pages.previewUrl }));

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

type Settled<T> = { value: T } | { status: number } | { error: string };

/** An action's outcome as a value: what it returned, its 404, or the database error it threw. */
function settle<T>(promise: Promise<T>): Promise<Settled<T>> & { done: () => boolean } {
  let done = false;
  const settled = promise.then(
    (value): Settled<T> => ({ value }),
    (error: unknown): Settled<T> => {
      if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
      const pg = (error as Error).cause ?? error;
      return { error: `${(pg as { code?: string }).code ?? ""} ${String(pg)}` };
    },
  );
  void settled.finally(() => (done = true));
  return Object.assign(settled, { done: () => done });
}

const SHOP = "https://shop.example.test";
const MUG = { title: "Trail mug", url: `${SHOP}/mug`, price: "24.99", note: "", image: "" };

function approveForm(draftId: DraftId, kidId: MemberId) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...MUG, draftId, kidId })) data.set(key, value);
  return data;
}

describe.skipIf(!serverUrl)("bulk import racing a kid's removal on a real Postgres server", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 10 });
    pool = testDb.pool;
    db = testDb.db;
    as.fallback = db;
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  async function session() {
    const client: Client = await testDb.connect();
    const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
    return { client, pid, db: drizzle({ client }) as unknown as Db };
  }

  /** Whether backend `pid` is blocked on a lock (pg_stat_activity, read on its own connection). */
  async function waitsOnLock(pid: number) {
    const { rows } = await pool.query<{ wait_event_type: string | null }>(
      "select wait_event_type from pg_stat_activity where pid = $1",
      [pid],
    );
    return rows[0]?.wait_event_type === "Lock";
  }

  /** Resolves once `pid` is blocked on a lock, or `p` has settled. */
  function blockedOrDone(pid: number, p: { done: () => boolean }) {
    return waitFor(async () => p.done() || (await waitsOnLock(pid)));
  }

  type Adult = TestMember & {
    user: CurrentUser;
    actor: { id: MemberId; familyId: TestMember["familyId"]; kind: "adult" };
  };

  async function adult(familyId: TestMember["familyId"], name: string): Promise<Adult> {
    const member = await addAdult(db, familyId, name);
    const [row] = await db
      .select({ id: users.id, name: users.name, email: users.email, image: users.image })
      .from(users)
      .innerJoin(members, eq(members.userId, users.id))
      .where(eq(members.id, member.id));
    return { ...member, user: row, actor: { id: member.id, familyId, kind: "adult" } };
  }

  /** Ann manages Maya (and Ben does too, when `coManager`); Maya's list has two drafts. */
  async function family({ coManager = false } = {}) {
    const familyId = await createFamily(db, "Whitfield");
    const ann = await adult(familyId, "Ann");
    const ben = await adult(familyId, "Ben");
    const maya = await addKid(db, familyId, coManager ? [ann.id, ben.id] : [ann.id], "Maya");
    const drafts = await db
      .insert(wishDrafts)
      .values(
        ["mug", "kite"].map((path) => ({
          listId: maya.listId,
          ownerMemberId: maya.id,
          familyId,
          url: `${SHOP}/${path}`,
          title: path,
          lookup: "filled" as const,
        })),
      )
      .returning({ id: wishDrafts.id });
    return { ann, ben, maya, drafts: drafts.map((d) => d.id) };
  }

  /**
   * Removes the kid as removeKid does (the family row, then the DELETE and its cascades), and
   * holds that transaction open until the test commits it.
   */
  async function holdKidRemoval(client: Client, kid: TestMember) {
    await client.query("begin");
    await client.query("select 1 from families where id = $1 for no key update", [kid.familyId]);
    await client.query("delete from members where id = $1", [kid.id]);
  }

  /** Runs an action as `who`, on the connection `on`. */
  function as_<T>(who: Adult, on: { db: Db }, action: () => Promise<T>) {
    return settle(as.request.run({ db: on.db, user: who.user }, action));
  }

  const wishesOn = (listId: ListId) =>
    db.select({ title: items.title }).from(items).where(eq(items.listId, listId));
  const draftsOn = (listId: ListId) =>
    db.select({ id: wishDrafts.id }).from(wishDrafts).where(eq(wishDrafts.listId, listId));

  describe("approving a draft vs removing the kid", () => {
    it("approval holding its draft first: the approval saves, then the removal goes through", async () => {
      const { ann, maya, drafts } = await family();
      const a = await session();
      const b = await session();
      const holding = pauseAfter(a.client, /^delete from "wish_drafts"/);
      const approving = as_(ann, a, () =>
        approveDraft({ status: "idle" }, approveForm(drafts[0], maya.id)),
      );
      await holding.reached;
      const removing = settle(removeKid(b.db, ann.actor, maya.id));
      await blockedOrDone(b.pid, removing);
      holding.release();

      expect(await approving).toEqual({ value: { status: "saved" } });
      expect(await removing).toEqual({ value: true });
    });

    it("removal first: the approval waits, then 404s and writes nothing", async () => {
      const { ann, maya, drafts } = await family();
      const a = await session();
      const b = await session();
      await holdKidRemoval(b.client, maya);
      const approving = as_(ann, a, () =>
        approveDraft({ status: "idle" }, approveForm(drafts[0], maya.id)),
      );
      await blockedOrDone(a.pid, approving);
      await b.client.query("commit");

      expect(await approving).toEqual({ status: 404 });
      expect(await wishesOn(maya.listId)).toEqual([]);
    });

    it("Add all holding its drafts first: both saved, then the removal goes through", async () => {
      const { ann, maya, drafts } = await family();
      const a = await session();
      const b = await session();
      const holding = pauseAfter(a.client, /^delete from "wish_drafts"/);
      const values = { ...MUG, priority: false };
      const approving = as_(ann, a, () =>
        approveAllDrafts({
          kidId: maya.id,
          drafts: drafts.map((draftId) => ({ draftId, values })),
        }),
      );
      await holding.reached;
      const removing = settle(removeKid(b.db, ann.actor, maya.id));
      await blockedOrDone(b.pid, removing);
      holding.release();

      expect(await approving).toEqual({ value: { approved: 2, invalid: {} } });
      expect(await removing).toEqual({ value: true });
    });
  });

  it("a manager whose link to the kid goes after the page's check gets a 404, and the draft stays", async () => {
    const { ann, maya, drafts } = await family({ coManager: true });
    const a = await session();
    const b = await session();
    // Ann's approval has checked that she manages Maya (its last read before writing)...
    const checked = pauseAfter(a.client, /"display_name" from "members"[\s\S]*"kid_managers"/);
    const approving = as_(ann, a, () =>
      approveDraft({ status: "idle" }, approveForm(drafts[0], maya.id)),
    );
    await checked.reached;
    // ...and then Ben takes her off Maya's managers: a membership change, so the family row first.
    await b.client.query("begin");
    await b.client.query("select 1 from families where id = $1 for no key update", [maya.familyId]);
    await b.client.query(
      "delete from kid_managers where kid_member_id = $1 and manager_member_id = $2",
      [maya.id, ann.id],
    );
    await b.client.query("commit");
    checked.release();

    expect(await approving).toEqual({ status: 404 });
    expect(await wishesOn(maya.listId)).toEqual([]);
    expect(await draftsOn(maya.listId)).toHaveLength(2);
    expect(
      await db
        .select()
        .from(kidManagers)
        .where(and(eq(kidManagers.kidMemberId, maya.id), eq(kidManagers.managerMemberId, ann.id))),
    ).toEqual([]);
  });

  it("an import waiting on a kid being removed is a 404, with nothing charged", async () => {
    const { ann, maya } = await family();
    const a = await session();
    const b = await session();
    await holdKidRemoval(b.client, maya);
    const importing = as_(ann, a, () =>
      importLinks({ kidId: maya.id, text: `${SHOP}/lamp ${SHOP}/socks` }),
    );
    await blockedOrDone(a.pid, importing);
    await b.client.query("commit");

    expect(await importing).toEqual({ status: 404 });
    const { rows } = await pool.query("select hits from link_import_counters where user_id = $1", [
      ann.user.id,
    ]);
    expect(rows).toEqual([]);
  });

  describe("looking up drafts", () => {
    /** Maya's two drafts, set back to waiting for a lookup. */
    async function pending() {
      const f = await family({ coManager: true });
      await db
        .update(wishDrafts)
        .set({ lookup: "pending", title: null })
        .where(eq(wishDrafts.listId, f.maya.listId));
      return f;
    }
    const lookupsOn = (listId: ListId) =>
      db
        .select({ lookup: wishDrafts.lookup, title: wishDrafts.title })
        .from(wishDrafts)
        .where(eq(wishDrafts.listId, listId))
        .orderBy(wishDrafts.seq);

    /** Holds the family row FOR UPDATE on `client` (as deleting a member does) until commit. */
    async function holdFamily(client: Client, familyId: TestMember["familyId"]) {
      await client.query("begin");
      await client.query("select 1 from families where id = $1 for update", [familyId]);
    }

    it("taking the drafts and storing what was found both wait for the family row", async () => {
      const { ann, maya, drafts } = await pending();
      const a = await session();
      const b = await session();
      const asked = pages.asked;

      // Taking the drafts waits while a membership change holds the family row...
      await holdFamily(b.client, maya.familyId);
      const looking = as_(ann, a, () => lookUpDrafts({ kidId: maya.id, ids: drafts }));
      await waitFor(
        async () => looking.done() || pages.asked > asked || (await waitsOnLock(a.pid)),
      );
      expect(pages.asked).toBe(asked);
      expect(await lookupsOn(maya.listId)).toEqual([
        { lookup: "pending", title: null },
        { lookup: "pending", title: null },
      ]);
      await b.client.query("commit");

      // ...the pages are fetched with no lock held, so the family can change meanwhile...
      await waitFor(async () => pages.asked === asked + 2);
      await holdFamily(b.client, maya.familyId);
      expect(await lookupsOn(maya.listId)).toEqual([
        { lookup: "nothing", title: null },
        { lookup: "nothing", title: null },
      ]);

      // ...and storing what they found waits for it too.
      pages.respond();
      await blockedOrDone(a.pid, looking);
      expect(looking.done()).toBe(false);
      expect(await lookupsOn(maya.listId)).toEqual([
        { lookup: "nothing", title: null },
        { lookup: "nothing", title: null },
      ]);
      await b.client.query("commit");

      expect(await looking).toEqual({ value: undefined });
      expect(await lookupsOn(maya.listId)).toEqual([
        { lookup: "filled", title: "Page for mug" },
        { lookup: "filled", title: "Page for kite" },
      ]);
    });

    it("a manager taken off the kid while the pages load gets a 404, and nothing is stored", async () => {
      const { ann, maya, drafts } = await pending();
      const a = await session();
      const b = await session();
      const asked = pages.asked;
      const looking = as_(ann, a, () => lookUpDrafts({ kidId: maya.id, ids: drafts }));
      await waitFor(async () => looking.done() || pages.asked === asked + 2);

      // Ben takes Ann off Maya's managers while her lookup is fetching: it isn't held up by it.
      await b.client.query("begin");
      await b.client.query("select 1 from families where id = $1 for no key update", [
        maya.familyId,
      ]);
      await b.client.query(
        "delete from kid_managers where kid_member_id = $1 and manager_member_id = $2",
        [maya.id, ann.id],
      );
      await b.client.query("commit");
      pages.respond();

      expect(await looking).toEqual({ status: 404 });
      expect(await lookupsOn(maya.listId)).toEqual([
        { lookup: "nothing", title: null },
        { lookup: "nothing", title: null },
      ]);
    });

    // #56, from #61's review: the editor themselves goes from the family mid-lookup. Maya's list
    // survives (Ben still manages her), so the 404 alone wouldn't show that nothing landed on it.
    type TakeOut = (f: Awaited<ReturnType<typeof pending>>, on: Db) => Promise<{ status: string }>;
    const takeOuts: [string, TakeOut][] = [
      ["the creator removes them", (f, on) => removeMember(on, f.ben.actor, f.ann.id)],
      ["they leave", (f, on) => leaveFamily(on, f.ann.user.id, f.ann.id, null)],
    ];
    it.each(takeOuts)(
      "an editor out of the family while the pages load (%s) gets a 404, and the kid's drafts stay as they were",
      async (_how, takeAnnOut) => {
        const f = await pending();
        const { ann, maya, drafts } = f;
        // Ben is the creator, so he may remove Ann.
        await db
          .update(families)
          .set({ createdByMemberId: f.ben.id })
          .where(eq(families.id, maya.familyId));
        const a = await session();
        const b = await session();
        const asked = pages.asked;
        const looking = as_(ann, a, () => lookUpDrafts({ kidId: maya.id, ids: drafts }));
        await waitFor(async () => looking.done() || pages.asked === asked + 2);

        expect(await settle(takeAnnOut(f, b.db))).toEqual({
          value: { status: expect.stringMatching(/^(removed|left)$/) },
        });
        pages.respond();

        expect(await looking).toEqual({ status: 404 });
        expect(await db.select().from(members).where(eq(members.id, ann.id))).toEqual([]);
        // Maya and her list are still there, with Ben, and the fetched titles never reached them.
        expect(
          await db
            .select({ manager: kidManagers.managerMemberId })
            .from(kidManagers)
            .where(eq(kidManagers.kidMemberId, maya.id)),
        ).toEqual([{ manager: f.ben.id }]);
        expect(await lookupsOn(maya.listId)).toEqual([
          { lookup: "nothing", title: null },
          { lookup: "nothing", title: null },
        ]);
      },
    );
  });

  it("a burst of approvals and imports against a removal never errors", async () => {
    const { ann, maya, drafts } = await family();
    const values = { ...MUG, priority: false };
    const results = await Promise.all([
      as_(ann, { db }, () => approveDraft({ status: "idle" }, approveForm(drafts[0], maya.id))),
      as_(ann, { db }, () =>
        approveAllDrafts({ kidId: maya.id, drafts: [{ draftId: drafts[1], values }] }),
      ),
      as_(ann, { db }, () => importLinks({ kidId: maya.id, text: `${SHOP}/lamp` })),
      settle(removeKid(db, ann.actor, maya.id)),
    ]);
    expect(results.filter((r) => "error" in r)).toEqual([]);
    expect(results[3]).toEqual({ value: true });
  });
});
