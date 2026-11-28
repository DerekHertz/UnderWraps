// Leaving and removing (#50) racing everything else that touches the same rows. PGlite has a single
// connection, so this needs a real Postgres server: set TEST_POSTGRES_URL to a role that may CREATE
// DATABASE (CI runs one; see README). Each run migrates a throwaway database and drops it after.
//
// Each race is run in both orders, pinned with a paused transaction, and every test ends by
// checking the whole database for broken invariants. A deadlock (40P01) or any other error fails
// the test. Every write, the tests' own setup included, must hold its family's lock
// (src/family/lock.ts): the database rejects one that doesn't (src/db/test-family-lock.ts).
// ./interleavings.postgres.test.ts pauses each pair at every query; these pin the cases by name.
import { and, eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { claimItem, unclaimItem } from "@/claims/fresh-page";
import type { Db } from "@/db/client";
import type { FamilyId, ItemId, MemberId } from "@/db/ids";
import { families, invites, items, kidManagers, lists, members, users } from "@/db/schema";
import { claimRows } from "@/db/test-fixtures";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import { createTestDatabase, pauseAfter, type TestDatabase } from "@/db/test-postgres";
import {
  blockedOrDone as blockedOrDoneOn,
  invariantViolations,
  openSession,
  settle,
} from "@/db/test-races";
import { itemInput } from "@/items/input";
import { withEditableList } from "@/items/can-edit-list";
import { addItem, deleteItem, updateItem } from "@/items/store";
import { addKid, removeKid } from "@/kids/store";
import { withFamilyWrite } from "./lock";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  leaveFamily,
  removeMember,
  rotateInvite,
  type FamilyUser,
} from "./store";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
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
const RENAMED = itemInput.parse({
  title: "Rain boots",
  url: "https://shop.example.test/boots",
  price: "",
  note: "",
  image: "",
  priority: true,
});

// The statement after which each transaction holds the family row: a membership change's lock, and
// a family's deletion.
const FAMILY_LOCKED = /from "families"[\s\S]* for no key update/i;
const FAMILY_DELETED = /^delete from "families"/;
const WRITTEN = {
  edit: /^update "items"/,
  delete: /^delete from "items"/,
  add: /^insert into "items"/,
};

describe.skipIf(!serverUrl)("leaving and removing on a real Postgres server", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;

  const session = () => openSession(testDb);
  const blockedOrDone = (pid: number, p: { done: () => boolean }) => blockedOrDoneOn(pool, pid, p);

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

  /** A wish on `ownerId`'s list, added by `by` (the owner, or the kid's manager). */
  async function wish(by: Person, ownerId: MemberId = by.member.id): Promise<ItemId> {
    const added = await withEditableList(db, by.member, { memberId: ownerId }, (tx, list) =>
      addItem(tx, list, EDIT),
    );
    return added!.id;
  }

  /** The write `who` makes on `ownerId`'s list: on `itemId` for an edit or delete. */
  function write(
    sessionDb: Db,
    who: Person,
    kind: keyof typeof WRITTEN,
    ownerId: MemberId,
    itemId: ItemId,
  ) {
    const actor = who.member;
    if (kind === "add") {
      return withEditableList(sessionDb, actor, { memberId: ownerId }, (tx, list) =>
        addItem(tx, list, RENAMED).then(() => true),
      );
    }
    return withEditableList(sessionDb, actor, { itemId }, (tx, list) =>
      kind === "edit" ? updateItem(tx, list, itemId, RENAMED) : deleteItem(tx, list, itemId),
    );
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

  async function titlesOn(ownerId: MemberId) {
    const rows = await db
      .select({ title: items.title })
      .from(items)
      .where(eq(items.ownerMemberId, ownerId));
    return rows.map((r) => r.title).sort();
  }

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 16 });
    ({ pool, db } = testDb);
    await installFamilyLockGuard(db);
  }, 60_000);

  afterEach(async () => {
    expect(await invariantViolations(pool)).toEqual([]);
  });

  afterAll(async () => {
    await testDb?.drop();
  }, 60_000);

  describe("leave vs a concurrent claim on your wish", () => {
    it("a claim already in flight lands first, then goes with the wish", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ann);
      const [a, b] = [await session(), await session()];

      // Ben's claim has inserted its row and not committed.
      const inserted = pauseAfter(a.client, /^insert into "claims"/);
      const claiming = settle(claimItem(a.db, ben.member, socks));
      await inserted.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, ann.member.id, null));
      await blockedOrDone(b.pid, leaving);
      expect(leaving.done() ? "left" : "waiting").toBe("waiting");
      inserted.release();

      expect(await claiming).toEqual({ value: { ok: true } });
      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await exists(items, socks)).toBe(false);
      expect(await claimRows(db, { itemId: socks })).toEqual([]);
    });

    it("a claim that arrives mid-leave waits, then finds the wish gone", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ann);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const leaving = settle(leaveFamily(a.db, ann.id, ann.member.id, null));
      await deleted.reached;
      const claiming = settle(claimItem(b.db, ben.member, socks));
      await blockedOrDone(b.pid, claiming);
      deleted.release();

      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await claiming).toEqual({ value: { ok: false, reason: "not_found" } });
      expect(await claimRows(db, { itemId: socks })).toEqual([]);
    });

    it("a burst of claims against a leave never errors", async () => {
      const { people } = await family("Ann", "Ben", "Cleo");
      const [ann, ben, cleo] = people;
      const wishes = await Promise.all([wish(ann), wish(ann), wish(ann)]);
      const results = await Promise.all([
        settle(leaveFamily(db, ann.id, ann.member.id, null)),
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
    it("a join already holding the family finishes first, so the leaver just leaves", async () => {
      const { familyId, token, people } = await family("Ann");
      const [ann] = people;
      const ben = await user("Ben");
      const [a, b] = [await session(), await session()];

      const locked = pauseAfter(a.client, FAMILY_LOCKED);
      const joining = settle(joinByInvite(a.db, ben, token));
      await locked.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, ann.member.id, FAMILY));
      await blockedOrDone(b.pid, leaving);
      locked.release();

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

      const deleted = pauseAfter(a.client, FAMILY_DELETED);
      const leaving = settle(leaveFamily(a.db, ann.id, ann.member.id, FAMILY));
      await deleted.reached;
      const joining = settle(joinByInvite(b.db, ben, token));
      await blockedOrDone(b.pid, joining);
      deleted.release();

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
      const socks = await wish(ben);
      const [a, b] = [await session(), await session()];

      const written = pauseAfter(a.client, WRITTEN.edit);
      const editing = settle(write(a.db, ben, "edit", ben.member.id, socks));
      await written.reached;
      const removing = settle(removeMember(b.db, ann.member, ben.member.id));
      await blockedOrDone(b.pid, removing);
      written.release();

      expect(await editing).toEqual({ value: true });
      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await exists(members, ben.member.id)).toBe(false);
      expect(await exists(items, socks)).toBe(false);
    });

    it("an edit or add that arrives mid-remove waits, then changes nothing", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const socks = await wish(ben);
      const [list] = await db.select().from(lists).where(eq(lists.memberId, ben.member.id));
      const [a, b, c] = [await session(), await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await deleted.reached;
      const editing = settle(write(b.db, ben, "edit", ben.member.id, socks));
      const adding = settle(write(c.db, ben, "add", ben.member.id, socks));
      await blockedOrDone(b.pid, editing);
      await blockedOrDone(c.pid, adding);
      deleted.release();

      expect(await removing).toEqual({ value: { status: "removed" } });
      // Both wait on the family lock, then find Ben gone before writing anything: saveItem and
      // removeItem answer null with a 404.
      expect(await editing).toEqual({ value: null });
      expect(await adding).toEqual({ value: null });
      expect(await db.select().from(lists).where(eq(lists.id, list.id))).toEqual([]);
      expect(await db.select().from(items).where(eq(items.listId, list.id))).toEqual([]);
    });
  });

  describe("the creator leaving vs their own concurrent remove", () => {
    it("leave first: creatorship moves on, so the remove is refused", async () => {
      const { familyId, people } = await family("Ann", "Ben", "Cleo");
      const [ann, ben] = people;
      const [a, b] = [await session(), await session()];

      const lockedFamily = pauseAfter(a.client, FAMILY_LOCKED);
      const leaving = settle(leaveFamily(a.db, ann.id, ann.member.id, null));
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

      const lockedFamily = pauseAfter(a.client, FAMILY_LOCKED);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await lockedFamily.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, ann.member.id, null));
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
          settle(leaveFamily(db, ann.id, ann.member.id, null)),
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
    /** A family with no invite rows, say once the people who made the links have left. */
    function dropInvites(familyId: FamilyId) {
      return withFamilyWrite(db, familyId, "membership", (tx) =>
        tx.delete(invites).where(eq(invites.familyId, familyId)),
      );
    }

    async function bothLeave(noInvites: boolean) {
      const { familyId, people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      if (noInvites) await dropInvites(familyId);
      const [a, b] = [await session(), await session()];

      // Ann has counted the adults (two) and is about to act on it.
      const counted = pauseAfter(a.client, /order by "members"\."created_at"/);
      const annLeaving = settle(leaveFamily(a.db, ann.id, ann.member.id, FAMILY));
      await counted.reached;
      const benLeaving = settle(leaveFamily(b.db, ben.id, ben.member.id, FAMILY));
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
        if (round % 2) await dropInvites(familyId);
        const results = await Promise.all(
          people.map((p) => settle(leaveFamily(db, p.id, p.member.id, FAMILY))),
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
    const mug = await wish(cleo);
    const [a, b] = [await session(), await session()];

    const inserted = pauseAfter(a.client, /^insert into "claims"/);
    const claiming = settle(claimItem(a.db, ben.member, mug));
    await inserted.reached;
    const removing = settle(removeMember(b.db, ann.member, ben.member.id));
    await blockedOrDone(b.pid, removing);
    inserted.release();

    expect(await claiming).toEqual({ value: { ok: true } });
    expect(await removing).toEqual({ value: { status: "removed" } });
    expect(await exists(items, mug)).toBe(true);
    expect(await claimRows(db, { itemId: mug })).toEqual([]);
  });

  /** Maya, a kid Ann manages (Ben too, with `coManager`), and her list. */
  async function kid(ann: Person, coManager?: Person) {
    const maya = (await addKid(db, ann.member, "Maya"))!;
    if (coManager) {
      // M2 has no co-manager screen; a link change is a membership change (src/family/lock.ts).
      await withFamilyWrite(db, ann.member.familyId, "membership", (tx) =>
        tx.insert(kidManagers).values({
          familyId: ann.member.familyId,
          kidMemberId: maya.id,
          managerMemberId: coManager.member.id,
        }),
      );
    }
    return maya.id;
  }

  async function managersOf(kidId: MemberId) {
    const rows = await db
      .select({ id: kidManagers.managerMemberId })
      .from(kidManagers)
      .where(eq(kidManagers.kidMemberId, kidId));
    return rows.map((r) => r.id);
  }

  describe("the last adult deleting the family vs their claim on their kid's wish", () => {
    it("deletion first: the claim waits on the family, then finds it gone", async () => {
      const { familyId, people } = await family("Ann");
      const [ann] = people;
      const maya = await kid(ann);
      const kite = await wish(ann, maya);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, FAMILY_DELETED);
      const leaving = settle(leaveFamily(a.db, ann.id, ann.member.id, FAMILY));
      await deleted.reached;
      const claiming = settle(claimItem(b.db, ann.member, kite));
      await blockedOrDone(b.pid, claiming);
      deleted.release();

      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await claiming).toEqual({ value: { ok: false, reason: "not_found" } });
      expect(await exists(families, familyId)).toBe(false);
    });

    it("claim first: the deletion waits for it, then takes the claim with the family", async () => {
      const { people } = await family("Ann");
      const [ann] = people;
      const maya = await kid(ann);
      const kite = await wish(ann, maya);
      const [a, b] = [await session(), await session()];

      const inserted = pauseAfter(a.client, /^insert into "claims"/);
      const claiming = settle(claimItem(a.db, ann.member, kite));
      await inserted.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, ann.member.id, FAMILY));
      await blockedOrDone(b.pid, leaving);
      inserted.release();

      expect(await claiming).toEqual({ value: { ok: true } });
      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await claimRows(db, { itemId: kite })).toEqual([]);
    });

    it("all at once, repeatedly: claims and unclaims on the kid's wishes never error", async () => {
      for (let round = 0; round < 6; round++) {
        const { familyId, people } = await family("Ann");
        const [ann] = people;
        const maya = await kid(ann);
        const wishes = [await wish(ann, maya), await wish(ann, maya), await wish(ann, maya)];
        await claimItem(db, ann.member, wishes[0]);
        const results = await Promise.all([
          settle(claimItem(db, ann.member, wishes[1])),
          settle(leaveFamily(db, ann.id, ann.member.id, FAMILY)),
          settle(claimItem(db, ann.member, wishes[2])),
          settle(unclaimItem(db, ann.member, wishes[0])),
        ]);
        expect(results.filter((r) => "error" in r)).toEqual([]);
        expect(await exists(families, familyId)).toBe(false);
      }
    });
  });

  describe("removing a co-manager vs the kid's other manager", () => {
    it("remove first: deleting the kid waits, and both succeed", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const maya = await kid(ann, ben);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await deleted.reached;
      const removingKid = settle(removeKid(b.db, ann.member, maya));
      await blockedOrDone(b.pid, removingKid);
      deleted.release();

      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await removingKid).toEqual({ value: true });
      expect(await exists(members, maya)).toBe(false);
    });

    it("kid deletion first: the remove waits, then removes Ben", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const maya = await kid(ann, ben);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const removingKid = settle(removeKid(a.db, ann.member, maya));
      await deleted.reached;
      const removing = settle(removeMember(b.db, ann.member, ben.member.id));
      await blockedOrDone(b.pid, removing);
      deleted.release();

      expect(await removingKid).toEqual({ value: true });
      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await exists(members, maya)).toBe(false);
      expect(await exists(members, ben.member.id)).toBe(false);
    });

    it("Ben leaving vs Ann deleting the kid they share: both succeed", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const maya = await kid(ann, ben);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, /^delete from "members"/);
      const leaving = settle(leaveFamily(a.db, ben.id, ben.member.id, null));
      await deleted.reached;
      const removingKid = settle(removeKid(b.db, ann.member, maya));
      await blockedOrDone(b.pid, removingKid);
      deleted.release();

      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await removingKid).toEqual({ value: true });
    });

    it("the other manager's link goes after the check: the remove wins, the link change fails", async () => {
      const { familyId, people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const maya = await kid(ann, ben);
      const [a, c] = [await session(), await session()];

      // M2 has no co-manager screen, so the link change is SQL, locking the family as one must.
      const checked = pauseAfter(a.client, /having count\(\*\) = 1/);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await checked.reached;
      const unlinking = settle(
        withFamilyWrite(c.db, familyId, "membership", (tx) =>
          tx
            .delete(kidManagers)
            .where(
              and(
                eq(kidManagers.kidMemberId, maya),
                eq(kidManagers.managerMemberId, ann.member.id),
              ),
            ),
        ),
      );
      await blockedOrDone(c.pid, unlinking);
      checked.release();

      expect(await removing).toEqual({ value: { status: "removed" } });
      // Ann's link was Maya's last one by then: the kid_has_manager trigger refuses it at commit.
      expect(await unlinking).toMatchObject({ error: expect.stringMatching(/^23514 /) });
      expect(await managersOf(maya)).toEqual([ann.member.id]);
    });

    it("the link goes first: the remove is blocked and names the kid", async () => {
      const { familyId, people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const maya = await kid(ann, ben);
      await withFamilyWrite(db, familyId, "membership", (tx) =>
        tx
          .delete(kidManagers)
          .where(
            and(eq(kidManagers.kidMemberId, maya), eq(kidManagers.managerMemberId, ann.member.id)),
          ),
      );

      expect(await removeMember(db, ann.member, ben.member.id)).toEqual({
        status: "blocked",
        kids: [{ id: maya, displayName: "Maya" }],
      });
      expect(await managersOf(maya)).toEqual([ben.member.id]);
    });
  });

  describe("resetting the invite link vs leaving", () => {
    it("leave first: the reset finds the member gone and changes nothing", async () => {
      const { familyId, people } = await family("Ann", "Ben");
      const [, ben] = people;
      const before = await activeInviteToken(db, familyId);
      const [a, b] = [await session(), await session()];

      const lockedFamily = pauseAfter(a.client, FAMILY_LOCKED);
      const leaving = settle(leaveFamily(a.db, ben.id, ben.member.id, null));
      await lockedFamily.reached;
      const resetting = settle(rotateInvite(b.db, familyId, ben.member.id));
      await blockedOrDone(b.pid, resetting);
      lockedFamily.release();

      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await resetting).toEqual({ value: null });
      expect(await activeInviteToken(db, familyId)).toBe(before);
    });

    it("the last adult deleting the family first: the reset finds it gone", async () => {
      const { familyId, people } = await family("Ann");
      const [ann] = people;
      const [a, b] = [await session(), await session()];

      const lockedFamily = pauseAfter(a.client, FAMILY_LOCKED);
      const leaving = settle(leaveFamily(a.db, ann.id, ann.member.id, FAMILY));
      await lockedFamily.reached;
      const resetting = settle(rotateInvite(b.db, familyId, ann.member.id));
      await blockedOrDone(b.pid, resetting);
      lockedFamily.release();

      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await resetting).toEqual({ value: null });
    });

    it("reset first: the new link is made, then goes with the member who made it", async () => {
      const { familyId, people } = await family("Ann", "Ben");
      const [, ben] = people;
      const [a, b] = [await session(), await session()];

      const revoked = pauseAfter(a.client, /^update "invites"/);
      const resetting = settle(rotateInvite(a.db, familyId, ben.member.id));
      await revoked.reached;
      const leaving = settle(leaveFamily(b.db, ben.id, ben.member.id, null));
      await blockedOrDone(b.pid, leaving);
      revoked.release();

      expect(await resetting).toMatchObject({ value: expect.any(String) });
      expect(await leaving).toEqual({ value: { status: "left" } });
      expect(await activeInviteToken(db, familyId)).toBeNull();
    });
  });

  // saveItem and removeItem (#7, #50): the right to change a list's wishes is checked and used in
  // one transaction that holds the family row (withEditableList), so a removal that commits first
  // leaves the wish untouched and 404s the write, and a write already holding the family finishes
  // before the removal.
  describe("wish writes vs removing the adult who makes them", () => {
    /** Ann (the creator) and Ben, and one wish: Ben's own, or with `coManaged` Maya's (both manage her). */
    async function setup(coManaged: boolean) {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const ownerId = coManaged ? await kid(ann, ben) : ben.member.id;
      const itemId = await wish(ben, ownerId);
      return { ann, ben, ownerId, itemId };
    }

    for (const kind of ["edit", "delete", "add"] as const) {
      it(`a co-manager's ${kind} on the kid's list in flight: the removal waits for it`, async () => {
        const { ann, ben, ownerId, itemId } = await setup(true);
        const [a, b] = [await session(), await session()];

        const written = pauseAfter(a.client, WRITTEN[kind]);
        const writing = settle(write(a.db, ben, kind, ownerId, itemId));
        await written.reached;
        const removing = settle(removeMember(b.db, ann.member, ben.member.id));
        await blockedOrDone(b.pid, removing);
        expect(removing.done() ? "removed" : "waiting").toBe("waiting");
        written.release();

        expect(await writing).toEqual({ value: true });
        expect(await removing).toEqual({ value: { status: "removed" } });
        // Maya and her list stay: the write Ben made while he was her manager stands.
        expect(await titlesOn(ownerId)).toEqual(
          { edit: ["Rain boots"], delete: [], add: ["Rain boots", "Wool socks"] }[kind],
        );
      });

      it(`the co-manager's removal first: their ${kind} on the kid's list waits, then 404s`, async () => {
        const { ann, ben, ownerId, itemId } = await setup(true);
        const [a, b] = [await session(), await session()];

        const locked = pauseAfter(a.client, FAMILY_LOCKED);
        const removing = settle(removeMember(a.db, ann.member, ben.member.id));
        await locked.reached;
        const writing = settle(write(b.db, ben, kind, ownerId, itemId));
        await blockedOrDone(b.pid, writing);
        expect(writing.done() ? "written" : "waiting").toBe("waiting");
        locked.release();

        expect(await removing).toEqual({ value: { status: "removed" } });
        expect(await writing).toEqual({ value: null });
        expect(await titlesOn(ownerId)).toEqual(["Wool socks"]);
        expect(await managersOf(ownerId)).toEqual([ann.member.id]);
      });
    }

    it("an owner's edit of their own wish in flight: their removal waits, then takes the wish", async () => {
      const { ann, ben, ownerId, itemId } = await setup(false);
      const [a, b] = [await session(), await session()];

      const written = pauseAfter(a.client, WRITTEN.edit);
      const writing = settle(write(a.db, ben, "edit", ownerId, itemId));
      await written.reached;
      const removing = settle(removeMember(b.db, ann.member, ben.member.id));
      await blockedOrDone(b.pid, removing);
      expect(removing.done() ? "removed" : "waiting").toBe("waiting");
      written.release();

      expect(await writing).toEqual({ value: true });
      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await exists(items, itemId)).toBe(false);
    });

    it("the owner's removal first: their edit waits, then 404s", async () => {
      const { ann, ben, ownerId, itemId } = await setup(false);
      const [a, b] = [await session(), await session()];

      const locked = pauseAfter(a.client, FAMILY_LOCKED);
      const removing = settle(removeMember(a.db, ann.member, ben.member.id));
      await locked.reached;
      const writing = settle(write(b.db, ben, "edit", ownerId, itemId));
      await blockedOrDone(b.pid, writing);
      expect(writing.done() ? "written" : "waiting").toBe("waiting");
      locked.release();

      expect(await removing).toEqual({ value: { status: "removed" } });
      expect(await writing).toEqual({ value: null });
      expect(await exists(items, itemId)).toBe(false);
    });

    it("the last adult's edit of their kid's wish in flight: deleting the family waits for it", async () => {
      const { people } = await family("Ann");
      const [ann] = people;
      const maya = await kid(ann);
      const itemId = await wish(ann, maya);
      const [a, b] = [await session(), await session()];

      const written = pauseAfter(a.client, WRITTEN.edit);
      const writing = settle(write(a.db, ann, "edit", maya, itemId));
      await written.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, ann.member.id, FAMILY));
      await blockedOrDone(b.pid, leaving);
      written.release();

      expect(await writing).toEqual({ value: true });
      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await exists(items, itemId)).toBe(false);
    });

    it("the last adult deleting the family first: their add to the kid's list waits, then 404s", async () => {
      const { familyId, people } = await family("Ann");
      const [ann] = people;
      const maya = await kid(ann);
      const itemId = await wish(ann, maya);
      const [a, b] = [await session(), await session()];

      const deleted = pauseAfter(a.client, FAMILY_DELETED);
      const leaving = settle(leaveFamily(a.db, ann.id, ann.member.id, FAMILY));
      await deleted.reached;
      const writing = settle(write(b.db, ann, "add", maya, itemId));
      await blockedOrDone(b.pid, writing);
      deleted.release();

      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await writing).toEqual({ value: null });
      expect(await exists(families, familyId)).toBe(false);
    });

    // Codex's 6616e66 deadlock: the add held the adult (FOR KEY SHARE) and needed the kid; the
    // family's cascade, scanning members in physical order after the adult's row was rewritten by
    // a rename, held the kid and needed the adult. The add now holds the family row, which the
    // deletion takes first, so the two never hold rows the other needs.
    it("the last adult deleting the family vs an add paused after its first lock, adult renamed", async () => {
      const { familyId, people } = await family("Ann");
      const [ann] = people;
      const maya = await kid(ann);
      await withFamilyWrite(db, familyId, "write", (tx) =>
        tx.update(members).set({ displayName: "Ann W." }).where(eq(members.id, ann.member.id)),
      );
      const [a, b] = [await session(), await session()];
      // Codex's repro ran on a near-empty table: the cascade scanned members in physical order.
      for (const s of [a, b]) {
        await s.client.query("set enable_indexscan = off; set enable_bitmapscan = off");
      }

      const locked = pauseAfter(a.client, / for (key )?share$/);
      const writing = settle(write(a.db, ann, "add", maya, maya as unknown as ItemId));
      await locked.reached;
      const leaving = settle(leaveFamily(b.db, ann.id, ann.member.id, FAMILY));
      await blockedOrDone(b.pid, leaving);
      locked.release();

      expect(await writing).toEqual({ value: true });
      expect(await leaving).toEqual({ value: { status: "family_deleted" } });
      expect(await exists(families, familyId)).toBe(false);
    });

    it("an adult who doesn't manage the kid can't write on her list", async () => {
      const { people } = await family("Ann", "Ben");
      const [ann, ben] = people;
      const maya = await kid(ann);
      const itemId = await wish(ann, maya);
      for (const kind of ["edit", "delete", "add"] as const) {
        expect(await write(db, ben, kind, maya, itemId)).toBeNull();
      }
      expect(await titlesOn(maya)).toEqual(["Wool socks"]);
    });
  });

  it("removing an adult from another family is not_found and changes nothing", async () => {
    const whitfields = await family("Ann", "Ben");
    const others = await family("Cal", "Dee");
    const result = await removeMember(db, whitfields.people[0].member, others.people[1].member.id);
    expect(result).toEqual({ status: "not_found" });
    expect(await exists(members, others.people[1].member.id)).toBe(true);
  });
});
