// Leaving and removing (#50) racing everything else that touches the same rows. PGlite has a single
// connection, so this needs a real Postgres server: set TEST_POSTGRES_URL to a role that may CREATE
// DATABASE (CI runs one; see README). Each run migrates a throwaway database and drops it after.
//
// Each race is run in both orders, pinned with a paused transaction, and every test ends by
// checking the whole database for orphans. A deadlock (40P01) or any other error fails the test.
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { claimItem } from "@/claims/store";
import type { Db } from "@/db/client";
import { isForeignKeyViolation } from "@/db/errors";
import type { FamilyId, ItemId } from "@/db/ids";
import { families, invites, items, lists, members, users } from "@/db/schema";
import { claimRows } from "@/db/test-fixtures";
import { createTestDatabase, pauseAfter, waitFor, type TestDatabase } from "@/db/test-postgres";
import { itemInput } from "@/items/input";
import { addItem, listOfMember, updateItem } from "@/items/store";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  leaveFamily,
  removeMember,
  type FamilyUser,
} from "./store";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

type Settled<T> = { value: T } | { error: string };

/** A promise's outcome as a value, so a deadlock or constraint error shows up in an assertion. */
function settle<T>(promise: Promise<T>): Promise<Settled<T>> & { done: () => boolean } {
  let done = false;
  const settled = promise.then(
    (value) => ({ value }),
    (error: unknown) => {
      const pg = (error as Error).cause ?? error;
      return { error: `${(pg as { code?: string }).code ?? ""} ${String(pg)}` };
    },
  );
  void settled.finally(() => (done = true));
  return Object.assign(settled, { done: () => done });
}

const FAMILY = "Whitfield";
const EDIT = itemInput.parse({
  title: "Wool socks",
  url: "https://shop.example.test/socks",
  price: "",
  note: "",
  image: "",
  priority: false,
});

describe.skipIf(!serverUrl)("leaving and removing on a real Postgres server", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;

  async function session() {
    const client = await testDb.connect();
    const pid = (await client.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
    const sessionDb: Db = drizzle({ client });
    return { client, pid, db: sessionDb };
  }

  /** Whether backend `pid` is blocked on a lock (pg_stat_activity, read on its own connection). */
  async function waitsOnLock(pid: number) {
    const { rows } = await pool.query<{ wait_event_type: string | null }>(
      "select wait_event_type from pg_stat_activity where pid = $1",
      [pid],
    );
    return rows[0]?.wait_event_type === "Lock";
  }

  /** Resolves once `pid` is blocked on a lock, or `p` has settled (the bug these tests catch). */
  function blockedOrDone(pid: number, p: { done: () => boolean }) {
    return waitFor(async () => p.done() || (await waitsOnLock(pid)));
  }

  type Person = FamilyUser & { member: AdultMember };

  async function user(name: string): Promise<FamilyUser> {
    const [row] = await db
      .insert(users)
      .values({ name, email: `${crypto.randomUUID()}@example.test` })
      .returning();
    return row;
  }

  async function memberOf(who: FamilyUser, familyId: FamilyId): Promise<AdultMember> {
    const [row] = await db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.userId, who.id));
    return { id: row.id, familyId, kind: "adult" };
  }

  /** The first name creates the family; the rest join through its link, in order. */
  async function family(...names: string[]) {
    const [founder, ...joiners] = await Promise.all(names.map(user));
    const { family } = await createFamilyWithOwner(db, founder, FAMILY);
    const token = (await activeInviteToken(db, family.id))!;
    for (const joiner of joiners) await joinByInvite(db, joiner, token);
    const people: Person[] = [];
    for (const who of [founder, ...joiners]) {
      people.push({ ...who, member: await memberOf(who, family.id) });
    }
    return { familyId: family.id, token, people };
  }

  async function wish(owner: AdultMember): Promise<ItemId> {
    const list = (await listOfMember(db, owner.id))!;
    return (await addItem(db, list, EDIT)).id;
  }

  async function exists(table: typeof families | typeof members | typeof items, id: string) {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(table)
      .where(sql`${table.id} = ${id}`);
    return row.n === 1;
  }

  async function creatorOf(familyId: FamilyId) {
    const [row] = await db
      .select({ creator: families.createdByMemberId })
      .from(families)
      .where(eq(families.id, familyId));
    return row?.creator ?? null;
  }

  async function adultsIn(familyId: FamilyId) {
    const rows = await db
      .select({ id: members.id })
      .from(members)
      .where(sql`${members.familyId} = ${familyId} and ${members.kind} = 'adult'`);
    return rows.map((r) => r.id);
  }

  /**
   * Every family has an adult and a creator, and nothing points at a row that's gone. Foreign keys
   * already rule most of these out; the first two are what only the locking guarantees.
   */
  async function orphans() {
    const { rows } = await pool.query<{ problem: string; n: number }>(`
      select 'family without an adult' as problem, count(*)::int as n from families f
        where not exists (select 1 from members m where m.family_id = f.id and m.kind = 'adult')
      union all
      select 'family without a creator', count(*)::int from families where created_by_member_id is null
      union all
      select 'kid without a manager', count(*)::int from members k where k.kind = 'kid'
        and not exists (select 1 from kid_managers km where km.kid_member_id = k.id)
      union all
      select 'member without a list', count(*)::int from members m
        where not exists (select 1 from lists l where l.member_id = m.id)
      union all
      select 'claim on a missing item', count(*)::int from claims c
        where not exists (select 1 from items i where i.id = c.item_id)`);
    return rows.filter((r) => r.n > 0);
  }

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 16 });
    ({ pool, db } = testDb);
  });

  afterEach(async () => {
    expect(await orphans()).toEqual([]);
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  describe("leave vs a concurrent claim on your wish", () => {
    it("a claim already in flight lands first, then goes with the wish", async () => {
      const { familyId, people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ann.member);
      const [a, b] = [await session(), await session()];

      // Session A is Ben's claim, inserted but not committed.
      await a.client.query("begin");
      await a.client.query(
        "insert into claims (item_id, owner_member_id, family_id, claimer_member_id) values ($1, $2, $3, $4)",
        [socks, ann.member.id, familyId, ben.member.id],
      );
      const leaving = settle(leaveFamily(b.db, ann.id, familyId, null));
      await blockedOrDone(b.pid, leaving);
      await a.client.query("commit");

      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await exists(items, socks)).toBe(false);
      expect(await claimRows(db, { itemId: socks })).toEqual([]);
    });

    it("a claim that arrives mid-leave waits, then finds the wish gone", async () => {
      const { familyId, people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ann.member);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const leaving = settle(leaveFamily(a.db, ann.id, familyId, null));
      await deleted.reached;
      const claiming = settle(claimItem(b.db, ben.member, socks));
      await blockedOrDone(b.pid, claiming);
      deleted.release();

      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await claiming).toEqual({ value: { ok: false, reason: "not_found" } });
      expect(await claimRows(db, { itemId: socks })).toEqual([]);
    });

    it("a burst of claims against a leave never errors", async () => {
      const { familyId, people } = await family("Ann", "Ben", "Cleo");
      const [ann, ben, cleo] = people;
      const wishes = await Promise.all([wish(ann.member), wish(ann.member), wish(ann.member)]);
      const results = await Promise.all([
        settle(leaveFamily(db, ann.id, familyId, null)),
        ...wishes.flatMap((w) => [
          settle(claimItem(db, ben.member, w)),
          settle(claimItem(db, cleo.member, w)),
        ]),
      ]);
      expect(results.filter((r) => "error" in r)).toEqual([]);
      expect(results[0]).toEqual({ value: { status: "left" } });
      for (const w of wishes) expect(await exists(items, w)).toBe(false);
    });
  });

  describe("the last adult leaving vs a concurrent join", () => {
    it("a join already holding the link finishes first, so the leaver just leaves", async () => {
      const { familyId, token, people } = await family("Ann");
      const [ann] = people;
      const ben = await user("Ben");
      const [a, b] = [await session(), await session()];

      const lockedInvite = pauseAfter(a.client, /for share/i);
      const joining = settle(joinByInvite(a.db, ben, token));
      await lockedInvite.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, familyId, FAMILY));
      await blockedOrDone(b.pid, leaving);
      lockedInvite.release();

      expect(await joining).toEqual({
        value: { status: "member", family: { id: familyId, name: FAMILY } },
      });
      // Not "family_deleted": once Ben is in, Ann isn't the last adult, typed name or not.
      expect(await leaving).toEqual({ value: { status: "left" } });
      const benMember = await memberOf(ben, familyId);
      expect(await adultsIn(familyId)).toEqual([benMember.id]);
      expect(await creatorOf(familyId)).toBe(benMember.id);
    });

    it("a join that arrives mid-delete waits, then finds the link gone", async () => {
      const { familyId, token, people } = await family("Ann");
      const [ann] = people;
      const ben = await user("Ben");
      const [a, b] = [await session(), await session()];

      const lockedInvites = pauseAfter(a.client, /from "invites"[\s\S]* for update/i);
      const leaving = settle(leaveFamily(a.db, ann.id, familyId, FAMILY));
      await lockedInvites.reached;
      const joining = settle(joinByInvite(b.db, ben, token));
      await blockedOrDone(b.pid, joining);
      lockedInvites.release();

      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await joining).toEqual({ value: { status: "invalid" } });
      expect(await exists(families, familyId)).toBe(false);
      expect(await db.select().from(members).where(eq(members.userId, ben.id))).toEqual([]);
    });
  });

  describe("remove vs the removed adult's concurrent wish edit", () => {
    it("an edit in flight lands first, then goes with the list", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ben.member);
      const [a, b] = [await session(), await session()];

      await a.client.query("begin");
      await a.client.query("update items set title = 'Edited' where id = $1", [socks]);
      const removing = settle(removeMember(b.db, ann.member, ben.member.id));
      await blockedOrDone(b.pid, removing);
      await a.client.query("commit");

      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await exists(members, ben.member.id)).toBe(false);
      expect(await exists(items, socks)).toBe(false);
    });

    it("an edit or add that arrives mid-remove waits, then changes nothing", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ben.member);
      const list = (await listOfMember(db, ben.member.id))!;
      const [a, b, c] = [await session(), await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await deleted.reached;
      const editing = settle(updateItem(b.db, list, socks, EDIT));
      const adding = settle(addItem(c.db, list, EDIT));
      await blockedOrDone(b.pid, editing);
      await blockedOrDone(c.pid, adding);
      deleted.release();

      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await editing).toEqual({ value: false });
      // The list is gone, so the insert's foreign key fails; saveItem answers that with a 404.
      const added = await addItem(db, list, EDIT).then(
        () => null,
        (error: unknown) => error,
      );
      expect(isForeignKeyViolation(added)).toBe(true);
      expect(await adding).toMatchObject({ error: expect.stringMatching(/^23503 /) });
      expect(await db.select().from(lists).where(eq(lists.id, list.id))).toEqual([]);
      expect(await db.select().from(items).where(eq(items.listId, list.id))).toEqual([]);
    });
  });

  describe("the creator leaving vs their own concurrent remove", () => {
    it("leave first: creatorship moves on, so the remove is refused", async () => {
      const { familyId, people } = await family("Ann", "Ben", "Cleo");
      const [ann, ben] = people;
      const [a, b] = [await session(), await session()];

      const lockedFamily = pauseAfter(a.client, /from "families"[\s\S]* for no key update/i);
      const leaving = settle(leaveFamily(a.db, ann.id, familyId, null));
      await lockedFamily.reached;
      const removing = settle(removeMember(b.db, ann.member, ben.member.id));
      await blockedOrDone(b.pid, removing);
      lockedFamily.release();

      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await removing).toEqual({ value: { status: "not_found" } });
      expect(await creatorOf(familyId)).toBe(ben.member.id);
      expect(await exists(members, ben.member.id)).toBe(true);
    });

    it("remove first: Ben goes, then creatorship skips him", async () => {
      const { familyId, people } = await family("Ann", "Ben", "Cleo");
      const [ann, ben, cleo] = people;
      const [a, b] = [await session(), await session()];

      const lockedFamily = pauseAfter(a.client, /from "families"[\s\S]* for no key update/i);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await lockedFamily.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, familyId, null));
      await blockedOrDone(b.pid, leaving);
      lockedFamily.release();

      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await creatorOf(familyId)).toBe(cleo.member.id);
      expect(await adultsIn(familyId)).toEqual([cleo.member.id]);
    });

    it("all at once, repeatedly: never an error, always a creator who is still there", async () => {
      for (let round = 0; round < 8; round++) {
        const { familyId, people } = await family("Ann", "Ben", "Cleo", "Dev");
        const [ann, ben, cleo] = people;
        const results = await Promise.all([
          settle(leaveFamily(db, ann.id, familyId, null)),
          settle(removeMember(db, ann.member, ben.member.id)),
          settle(removeMember(db, ann.member, cleo.member.id)),
        ]);
        expect(results.filter((r) => "error" in r)).toEqual([]);
        const creator = await creatorOf(familyId);
        expect(await adultsIn(familyId)).toContain(creator);
        expect(creator).not.toBe(ann.member.id);
      }
    });
  });

  describe("the last two adults leaving at once", () => {
    async function bothLeave(dropInvites: boolean) {
      const { familyId, people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      // With no invite rows (say the people who made the links have left), only the family-row
      // lock keeps the two leaves apart.
      if (dropInvites) await db.delete(invites).where(eq(invites.familyId, familyId));
      const [a, b] = [await session(), await session()];

      // Ann has counted the adults (two) and is about to act on it.
      const counted = pauseAfter(a.client, /order by "members"\."created_at"/);
      const annLeaving = settle(leaveFamily(a.db, ann.id, familyId, FAMILY));
      await counted.reached;
      const benLeaving = settle(leaveFamily(b.db, ben.id, familyId, FAMILY));
      await blockedOrDone(b.pid, benLeaving);
      counted.release();

      const statuses = [await annLeaving, await benLeaving];
      expect(statuses).toEqual([
        { value: { status: "left" } },
        { value: { status: "family_deleted" } },
      ]);
      expect(await exists(families, familyId)).toBe(false);
      expect(await adultsIn(familyId)).toEqual([]);
    }

    it("exactly one deletes the family (family with an invite link)", () => bothLeave(false));
    it("exactly one deletes the family (family with no invite rows)", () => bothLeave(true));

    it("all at once, repeatedly: one leaves, one deletes, nothing is left behind", async () => {
      for (let round = 0; round < 10; round++) {
        const { familyId, people } = await family("Ann", "Ben");
        if (round % 2) await db.delete(invites).where(eq(invites.familyId, familyId));
        const results = await Promise.all(
          people.map((p) => settle(leaveFamily(db, p.id, familyId, FAMILY))),
        );
        const statuses = results.map((r) => ("value" in r ? r.value.status : r.error)).sort();
        expect(statuses).toEqual(["family_deleted", "left"]);
        expect(await exists(families, familyId)).toBe(false);
      }
    });
  });

  it("a removed adult with a claim in flight on someone else's wish: the claim goes with them", async () => {
    const { people } = await family("Ann", "Ben", "Cleo");
    const [ann, ben, cleo] = people;
    const mug = await wish(cleo.member);
    const [a, b] = [await session(), await session()];

    await a.client.query("begin");
    await a.client.query(
      "insert into claims (item_id, owner_member_id, family_id, claimer_member_id) values ($1, $2, $3, $4)",
      [mug, cleo.member.id, cleo.member.familyId, ben.member.id],
    );
    const removing = settle(removeMember(b.db, ann.member, ben.member.id));
    await blockedOrDone(b.pid, removing);
    await a.client.query("commit");

    expect(await removing).toEqual({ value: { status: "removed" } });
    expect(await exists(items, mug)).toBe(true);
    expect(await claimRows(db, { itemId: mug })).toEqual([]);
  });

  it("removing an adult from another family is not_found and changes nothing", async () => {
    const whitfields = await family("Ann", "Ben");
    const others = await family("Cal", "Dee");
    const result = await removeMember(db, whitfields.people[0].member, others.people[1].member.id);
    expect(result).toEqual({ status: "not_found" });
    expect(await exists(members, others.people[1].member.id)).toBe(true);
  });
});
