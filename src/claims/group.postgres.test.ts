// Bought and group-gift races (#52) on a real Postgres server. PGlite runs one query at a time, so
// only a server with a pool of connections shows the claim-row locks deciding them. Set
// TEST_POSTGRES_URL to a role that may CREATE DATABASE (CI runs a postgres service; see README).
//
// Two kinds of test: deterministic interleavings, which hold one side's transaction at a chosen
// point and show the other side waiting for it, and repeated free-for-alls, which let the server
// pick the order. Every test ends by checking no contributor row outlived its claim or member.
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import type { ItemId, MemberId } from "@/db/ids";
import { claimContributors, claims, families, invites, members, users } from "@/db/schema";
import { addAdult, addItem, createFamily, type TestMember } from "@/db/test-fixtures";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { rotateInvite } from "@/family/store";
import { chipIn, claimItem, leaveChipIn, setBought, setChipIn, unclaimItem } from "./store";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

const ROUNDS = 15;

describe.skipIf(!serverUrl)("bought and group gifts on a real Postgres server", () => {
  let testDb: TestDatabase;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 24 });
    db = testDb.db;
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  const adult = (m: TestMember): AdultMember => ({
    id: m.id,
    familyId: m.familyId,
    kind: "adult",
  });

  /** Ann's wish, claimed by Ben and open to chip-in; Cal, Dee and Eve may join. */
  async function openGroup() {
    const familyId = await createFamily(db, "Whitfield");
    const [ann, ben, cal, dee, eve] = await Promise.all(
      ["Ann Whitfield", "Ben Okafor", "Cal Whitfield", "Dee Whitfield", "Eve Whitfield"].map(
        (name) => addAdult(db, familyId, name),
      ),
    );
    const item = await addItem(db, ann);
    expect(await claimItem(db, adult(ben), item)).toEqual({ ok: true });
    expect(await setChipIn(db, adult(ben), item, true)).toEqual({ ok: true });
    return { familyId, ann, ben, cal, dee, eve, item };
  }

  type Group = Awaited<ReturnType<typeof openGroup>>;

  async function claimOn(itemId: ItemId) {
    const [row] = await db.select().from(claims).where(eq(claims.itemId, itemId));
    return row;
  }

  async function contributorsOn(itemId: ItemId) {
    const rows = await db
      .select({ memberId: claimContributors.memberId })
      .from(claimContributors)
      .innerJoin(claims, eq(claims.id, claimContributors.claimId))
      .where(eq(claims.itemId, itemId))
      .orderBy(claimContributors.createdAt);
    return rows.map((r) => r.memberId);
  }

  /** Contributor rows whose claim or member is gone. The foreign keys make this zero. */
  async function orphans() {
    const { rows } = await testDb.pool.query<{ n: string }>(
      `select count(*) as n from claim_contributors cc
         left join claims c on c.id = cc.claim_id
         left join members m on m.id = cc.member_id
       where c.id is null or m.id is null`,
    );
    return Number(rows[0].n);
  }

  /** A rejected query as its Postgres code (40P01 is a deadlock) and first line. */
  function failure(reason: unknown) {
    const error = reason as { message?: string; cause?: { code?: string } };
    return `${error.cause?.code ?? "?"} ${String(error.message).split("\n")[0]}`;
  }

  /** Sessions of this test database waiting on a lock right now. */
  async function waitingOnLocks() {
    const { rows } = await testDb.pool.query<{ n: string }>(
      `select count(*) as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`,
    );
    return Number(rows[0].n);
  }

  async function until(condition: () => Promise<boolean>, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (!(await condition())) {
      if (Date.now() > deadline) throw new Error("timed out waiting");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  /**
   * A database handle on its own connection whose next query matching `pattern` holds after it
   * returns, until `release()`, keeping whatever locks the query took. `reached` resolves then.
   */
  async function paused(pattern: RegExp) {
    const client: Client = await testDb.connect();
    let reached!: () => void;
    let release!: () => void;
    const reachedP = new Promise<void>((resolve) => (reached = resolve));
    const released = new Promise<void>((resolve) => (release = resolve));
    const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
    let armed = true;
    (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
      const result = await query(...args);
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text;
      if (armed && text && pattern.test(text)) {
        armed = false;
        reached();
        await released;
      }
      return result;
    };
    return { db: drizzle({ client }) as unknown as Db, reached: reachedP, release };
  }

  /**
   * A member leaving or being removed, with #50's locks in #50's order (user row, family row,
   * invite rows, member row) and then the member row deleted, which cascades into their claims and
   * contributor rows.
   */
  function departure(on: Db, member: TestMember) {
    return on.transaction(async (tx) => {
      const [row] = await tx
        .select({ userId: members.userId })
        .from(members)
        .where(eq(members.id, member.id));
      if (!row?.userId) return;
      await tx.select().from(users).where(eq(users.id, row.userId)).for("no key update");
      await tx
        .select({ id: families.id })
        .from(families)
        .where(eq(families.id, member.familyId))
        .for("no key update");
      await tx
        .select({ id: invites.id })
        .from(invites)
        .where(eq(invites.familyId, member.familyId))
        .for("update");
      await tx
        .select({ id: members.id })
        .from(members)
        .where(eq(members.id, member.id))
        .for("update");
      await tx.delete(members).where(eq(members.id, member.id));
    });
  }

  /**
   * The last adult's leave (#50): user, family and invite locks, then the family row deleted. Its
   * cascade deletes every member row in one statement, and only then their lists, items, claims and
   * contributor rows, so it holds all the family's member rows while it waits on any claim.
   */
  function familyDeletion(on: Db, last: TestMember) {
    return on.transaction(async (tx) => {
      const [row] = await tx
        .select({ userId: members.userId })
        .from(members)
        .where(eq(members.id, last.id));
      await tx.select().from(users).where(eq(users.id, row.userId!)).for("no key update");
      await tx
        .select({ id: families.id })
        .from(families)
        .where(eq(families.id, last.familyId))
        .for("no key update");
      await tx
        .select({ id: invites.id })
        .from(invites)
        .where(eq(invites.familyId, last.familyId))
        .for("update");
      await tx.delete(families).where(eq(families.id, last.familyId));
    });
  }

  const CLAIM_LOCK = /from "claims"[\s\S]*for (share|update)/i;

  describe("chip-in vs unclaim", () => {
    it("an unclaim that waited on a chip-in counts the newcomer and asks first", async () => {
      const { ben, cal, item } = await openGroup();
      const hold = await paused(CLAIM_LOCK);

      const joining = chipIn(hold.db, adult(cal), item);
      await hold.reached;
      const unclaiming = unclaimItem(db, adult(ben), item);
      await until(async () => (await waitingOnLocks()) === 1);
      hold.release();

      expect(await joining).toEqual({ ok: true });
      expect(await unclaiming).toEqual({
        ok: false,
        reason: "confirm",
        bought: false,
        contributors: 1,
      });
      expect(await contributorsOn(item)).toEqual([cal.id]);
      expect(await orphans()).toBe(0);
    });

    it("a chip-in that waited on an unclaim finds the gift gone", async () => {
      const { ben, cal, item } = await openGroup();
      const hold = await paused(CLAIM_LOCK);

      const unclaiming = unclaimItem(hold.db, adult(ben), item, { confirmed: true });
      await hold.reached;
      const joining = chipIn(db, adult(cal), item);
      await until(async () => (await waitingOnLocks()) === 1);
      hold.release();

      expect(await unclaiming).toEqual({ ok: true });
      expect(await joining).toEqual({ ok: false, reason: "not_open" });
      expect(await claimOn(item)).toBeUndefined();
      expect(await orphans()).toBe(0);
    });

    it("free-for-all: never an error, and an unasked unclaim never drops anyone", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { ben, cal, dee, item } = await openGroup();
        const [c, d, u] = await Promise.all([
          chipIn(db, adult(cal), item),
          chipIn(db, adult(dee), item),
          unclaimItem(db, adult(ben), item),
        ]);
        const joined = [c, d].filter((r) => r.ok).length;
        if (u.ok) {
          // It went before anyone joined, and whoever came after found it gone.
          expect(joined).toBe(0);
          expect(await claimOn(item)).toBeUndefined();
        } else {
          // It asked about whoever was in when it ran (more may have joined after) and dropped
          // nobody.
          expect(u).toEqual({
            ok: false,
            reason: "confirm",
            bought: false,
            contributors: expect.any(Number),
          });
          const asked = (u as { contributors: number }).contributors;
          expect(asked).toBeGreaterThanOrEqual(1);
          expect(asked).toBeLessThanOrEqual(joined);
          expect(await contributorsOn(item)).toHaveLength(joined);
        }
      }
      expect(await orphans()).toBe(0);
    });

    it("free-for-all with a confirmed unclaim: it always goes, with everyone in it", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { ben, cal, dee, item } = await openGroup();
        const results = await Promise.all([
          chipIn(db, adult(cal), item),
          unclaimItem(db, adult(ben), item, { confirmed: true }),
          chipIn(db, adult(dee), item),
        ]);
        expect(results[1]).toEqual({ ok: true });
        expect(await claimOn(item)).toBeUndefined();
      }
      expect(await orphans()).toBe(0);
    });
  });

  describe("chip-in vs close", () => {
    it("a close that waited on a chip-in keeps the newcomer", async () => {
      const { ben, cal, item } = await openGroup();
      const hold = await paused(CLAIM_LOCK);

      const joining = chipIn(hold.db, adult(cal), item);
      await hold.reached;
      const closing = setChipIn(db, adult(ben), item, false);
      await until(async () => (await waitingOnLocks()) === 1);
      hold.release();

      expect(await joining).toEqual({ ok: true });
      expect(await closing).toEqual({ ok: true });
      expect(await claimOn(item)).toEqual(expect.objectContaining({ chipInOpen: false }));
      expect(await contributorsOn(item)).toEqual([cal.id]);
    });

    it("a chip-in that waited on a close is turned away", async () => {
      const { ben, cal, item } = await openGroup();
      // Ben's close, in flight: the update has run and not yet committed.
      const closer = await testDb.connect();
      await closer.query("begin");
      await closer.query(
        `update claims set chip_in_open = false where item_id = $1 and claimer_member_id = $2`,
        [item, ben.id],
      );

      const joining = chipIn(db, adult(cal), item);
      await until(async () => (await waitingOnLocks()) === 1);
      await closer.query("commit");

      expect(await joining).toEqual({ ok: false, reason: "not_open" });
      expect(await contributorsOn(item)).toEqual([]);
    });

    it("free-for-all: once closed, nobody new is in", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { ben, cal, dee, eve, item } = await openGroup();
        const [c, closed, d, e] = await Promise.all([
          chipIn(db, adult(cal), item),
          setChipIn(db, adult(ben), item, false),
          chipIn(db, adult(dee), item),
          chipIn(db, adult(eve), item),
        ]);
        expect(closed).toEqual({ ok: true });
        const joined = [c, d, e].filter((r) => r.ok).length;
        expect(await contributorsOn(item)).toHaveLength(joined);
        for (const r of [c, d, e]) expect([true, "not_open"]).toContain(r.ok || r.reason);
        // Whoever lost the race stays out: the group is closed now.
        const late = [cal, dee, eve].filter((_, i) => ![c, d, e][i].ok);
        for (const member of late) {
          expect(await chipIn(db, adult(member), item)).toEqual({ ok: false, reason: "not_open" });
        }
        expect(await contributorsOn(item)).toHaveLength(joined);
      }
    });
  });

  it("the same member chipping in many times at once is in once", async () => {
    const { cal, item } = await openGroup();
    const warm = await Promise.all(Array.from({ length: 10 }, () => testDb.pool.connect()));
    warm.forEach((client) => client.release());

    const results = await Promise.all(
      Array.from({ length: 10 }, () => chipIn(db, adult(cal), item)),
    );

    expect(results).toEqual(Array(10).fill({ ok: true }));
    expect(await contributorsOn(item)).toEqual([cal.id]);
  });

  describe("mark bought vs unclaim", () => {
    it("bought after an unclaim that held the claim finds it gone", async () => {
      const { ben, item } = await openGroup();
      await setChipIn(db, adult(ben), item, false);
      const hold = await paused(CLAIM_LOCK);

      const unclaiming = unclaimItem(hold.db, adult(ben), item);
      await hold.reached;
      const buying = setBought(db, adult(ben), item, true);
      await until(async () => (await waitingOnLocks()) === 1);
      hold.release();

      expect(await unclaiming).toEqual({ ok: true });
      expect(await buying).toEqual({ ok: false, reason: "not_claimer" });
      expect(await claimOn(item)).toBeUndefined();
    });

    it("free-for-all: either it's gone, or it's bought and the unclaim asks", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { ben, item } = await openGroup();
        await setChipIn(db, adult(ben), item, false);
        const [bought, unclaimed] = await Promise.all([
          setBought(db, adult(ben), item, true),
          unclaimItem(db, adult(ben), item),
        ]);
        if (unclaimed.ok) {
          expect(bought).toEqual({ ok: false, reason: "not_claimer" });
          expect(await claimOn(item)).toBeUndefined();
        } else {
          expect(bought).toEqual({ ok: true });
          expect(unclaimed).toEqual({
            ok: false,
            reason: "confirm",
            bought: true,
            contributors: 0,
          });
          expect((await claimOn(item)).boughtAt).toBeInstanceOf(Date);
        }
      }
    });
  });

  describe("a contributor leaving vs the organizer unclaiming", () => {
    it("an unclaim that waited on a leave no longer counts them", async () => {
      const { ben, cal, item } = await openGroup();
      await chipIn(db, adult(cal), item);
      const hold = await paused(CLAIM_LOCK);

      const leaving = leaveChipIn(hold.db, adult(cal), item);
      await hold.reached;
      const unclaiming = unclaimItem(db, adult(ben), item);
      await until(async () => (await waitingOnLocks()) === 1);
      hold.release();

      expect(await leaving).toEqual({ ok: true });
      expect(await unclaiming).toEqual({ ok: true });
      expect(await claimOn(item)).toBeUndefined();
      expect(await orphans()).toBe(0);
    });

    it("free-for-all, leaving the group or the family: never an error or an orphan", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { ben, cal, dee, item } = await openGroup();
        await chipIn(db, adult(cal), item);
        await chipIn(db, adult(dee), item);
        const [left, , unclaimed] = await Promise.all([
          leaveChipIn(db, adult(cal), item),
          departure(db, dee),
          unclaimItem(db, adult(ben), item, { confirmed: true }),
        ]);
        expect(unclaimed).toEqual({ ok: true });
        expect([true, "not_in"]).toContain(left.ok || left.reason);
        expect(await claimOn(item)).toBeUndefined();
      }
      expect(await orphans()).toBe(0);
    });
  });

  describe("against the family's deletion (#50's last adult leaving)", () => {
    // Each claim write locks its actor's member row before any claim row (step 4 of #50's lock
    // order), so a deletion that holds every member row can't also be waiting on its claim lock.
    for (const [name, act] of [
      ["a chip-in", (on: Db, g: Group) => chipIn(on, adult(g.cal), g.item)],
      ["a leave", (on: Db, g: Group) => leaveChipIn(on, adult(g.dee), g.item)],
      [
        "an unclaim",
        (on: Db, g: Group) => unclaimItem(on, adult(g.ben), g.item, { confirmed: true }),
      ],
    ] as const) {
      it(`${name} holding its claim lock, then the family deleted: no deadlock`, async () => {
        const g = await openGroup();
        await chipIn(db, adult(g.dee), g.item);
        const hold = await paused(CLAIM_LOCK);

        const acting = act(hold.db, g);
        await hold.reached;
        const deleting = familyDeletion(db, g.ann);
        await until(async () => (await waitingOnLocks()) === 1);
        hold.release();

        const results = await Promise.allSettled([acting, deleting]);
        expect(results.map((r) => (r.status === "rejected" ? failure(r.reason) : "ok"))).toEqual([
          "ok",
          "ok",
        ]);
        expect(await claimOn(g.item)).toBeUndefined();
        expect(await orphans()).toBe(0);
      });
    }

    it("free-for-all: every claim action and the deletion, never an error", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const g = await openGroup();
        await chipIn(db, adult(g.dee), g.item);
        const results = await Promise.allSettled([
          chipIn(db, adult(g.cal), g.item),
          chipIn(db, adult(g.eve), g.item),
          leaveChipIn(db, adult(g.dee), g.item),
          setBought(db, adult(g.ben), g.item, true),
          setChipIn(db, adult(g.ben), g.item, false),
          unclaimItem(db, adult(g.ben), g.item, { confirmed: round % 2 === 0 }),
          familyDeletion(db, g.ann),
        ]);
        const failures = results.filter((r) => r.status === "rejected");
        expect(failures.map((f) => failure((f as PromiseRejectedResult).reason))).toEqual([]);
        expect(await claimOn(g.item)).toBeUndefined();
      }
      expect(await orphans()).toBe(0);
    });
  });

  describe("against #50's departures", () => {
    it("a chip-in by someone who is leaving waits for them to go, then is not_found", async () => {
      const { cal, item } = await openGroup();
      const hold = await paused(/from "members"[\s\S]*for update/i);

      const leaving = departure(hold.db, cal);
      await hold.reached;
      const joining = chipIn(db, adult(cal), item);
      await until(async () => (await waitingOnLocks()) === 1);
      hold.release();

      await leaving;
      expect(await joining).toEqual({ ok: false, reason: "not_found" });
      expect(await contributorsOn(item)).toEqual([]);
      expect(await orphans()).toBe(0);
    });

    it("the organizer leaving while others join and leave: the claim goes with all of them", async () => {
      const { ben, cal, dee, eve, item } = await openGroup();
      await chipIn(db, adult(dee), item);
      const hold = await paused(CLAIM_LOCK);

      const joining = chipIn(hold.db, adult(cal), item);
      await hold.reached;
      const leaving = departure(db, ben);
      const others = Promise.all([leaveChipIn(db, adult(dee), item), chipIn(db, adult(eve), item)]);
      await until(async () => (await waitingOnLocks()) >= 1);
      hold.release();

      expect(await joining).toEqual({ ok: true });
      await leaving;
      await others;
      expect(await claimOn(item)).toBeUndefined();
      expect(await orphans()).toBe(0);
    });

    it("free-for-all with every claim action, departures and invite resets: no deadlock", async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { familyId, ann, ben, cal, dee, eve, item } = await openGroup();
        const other = await addItem(db, ann);
        await chipIn(db, adult(dee), item);
        await db.insert(invites).values({ familyId, createdByMemberId: ann.id });
        const results = await Promise.allSettled([
          chipIn(db, adult(cal), item),
          chipIn(db, adult(eve), item),
          leaveChipIn(db, adult(dee), item),
          setBought(db, adult(ben), item, true),
          setChipIn(db, adult(ben), item, round % 2 === 0),
          unclaimItem(db, adult(ben), item, { confirmed: round % 3 === 0 }),
          claimItem(db, adult(cal), other),
          chipIn(db, adult(dee), other),
          departure(db, round % 2 === 0 ? cal : ben),
          departure(db, eve),
          rotateInvite(db, familyId, ann.id),
        ]);
        const failures = results.filter((r) => r.status === "rejected");
        expect(failures.map((f) => failure((f as PromiseRejectedResult).reason))).toEqual([]);
      }
      expect(await orphans()).toBe(0);
    });
  });

  it("every contributor row matches its claim's family, owner and organizer", async () => {
    // The composite FK in action: a row naming another organizer is refused.
    const { ann, cal, dee, item } = await openGroup();
    const claim = await claimOn(item);
    await expect(
      db.insert(claimContributors).values({
        claimId: claim.id,
        familyId: claim.familyId,
        ownerMemberId: ann.id,
        claimerMemberId: dee.id as MemberId,
        memberId: cal.id,
      }),
    ).rejects.toMatchObject({
      cause: { code: "23503", constraint: "claim_contributors_claim_fk" },
    });
    expect(
      await db.select().from(claimContributors).where(eq(claimContributors.claimId, claim.id)),
    ).toEqual([]);
  });
});
