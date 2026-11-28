// Randomized load on one family (#50): concurrent workers make random claims, unclaims, bought
// marks, chip-in opens, closes, joins and leaves (#52), wish adds, edits and deletes, draft imports,
// lookups, approvals and discards (#59), kid adds, renames and removals, self-renames, joins,
// leaves, removals and invite resets for a few seconds, then everyone leaves at once while the
// writes go on, until the family is deleted. Any error (a deadlock, a constraint error, a write
// without its family lock), or a leave or removal answering "retry", fails the test; "not found"
// answers are fine. The invariants are checked at the end. Needs a real
// Postgres server: set TEST_POSTGRES_URL (see README). STRESS_MS sets each phase's length.
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { renameSelf } from "@/account/store";
import {
  chipIn,
  claimItem,
  leaveChipIn,
  setBought,
  setChipIn,
  unclaimItem,
} from "@/claims/fresh-page";
import type { Db } from "@/db/client";
import type { DraftId, FamilyId, ItemId, MemberId } from "@/db/ids";
import { families, items, kidManagers, members, users } from "@/db/schema";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { invariantViolations, openSession } from "@/db/test-races";
import {
  approveDrafts,
  deleteDraft,
  fillDraft,
  queueImport,
  takeForLookup,
  withDraftWrite,
} from "@/drafts/store";
import { withEditableList } from "@/items/can-edit-list";
import { itemInput } from "@/items/input";
import { addItem, deleteItem, listOfMember, updateItem } from "@/items/store";
import { addKid, removeKid, renameKid } from "@/kids/store";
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

const PHASE_MS = Number(process.env.STRESS_MS ?? 3000);
const WORKERS = 12;
const FAMILY = "Whitfield";

const wish = (n: number, priority = false) =>
  itemInput.parse({
    title: `Wish ${n}`,
    url: `https://shop.example.test/${n}`,
    price: String(n % 50),
    note: "",
    image: "",
    priority,
  });

const pick = <T>(xs: T[]): T | undefined => xs[Math.floor(Math.random() * xs.length)];

describe.skipIf(!serverUrl)("one family under random concurrent load", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: WORKERS + 4 });
    ({ pool, db } = testDb);
    await installFamilyLockGuard(db);
  }, 60_000);

  afterAll(async () => {
    await testDb?.drop();
  }, 60_000);

  async function newUser(name: string): Promise<FamilyUser> {
    const [row] = await db
      .insert(users)
      .values({ name, email: `${crypto.randomUUID()}@example.test` })
      .returning();
    return row;
  }

  /** A snapshot, read without locks: every operation must cope with it being stale. */
  async function snapshot(familyId: FamilyId) {
    const people = await db
      .select({ id: members.id, kind: members.kind, userId: members.userId })
      .from(members)
      .where(eq(members.familyId, familyId));
    const wishes = await db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.familyId, familyId));
    const [family] = await db
      .select({ creator: families.createdByMemberId })
      .from(families)
      .where(eq(families.id, familyId));
    const { rows: gifts } = await pool.query<{
      itemId: ItemId;
      owner: MemberId;
      organizer: MemberId;
      open: boolean;
      contributors: MemberId[];
    }>(
      `select c.item_id "itemId", c.owner_member_id owner, c.claimer_member_id organizer,
              c.chip_in_open open,
              coalesce(array_agg(cc.member_id) filter (where cc.member_id is not null), '{}')
                contributors
         from claims c left join claim_contributors cc on cc.claim_id = c.id
        where c.family_id = $1 group by c.id`,
      [familyId],
    );
    const { rows: drafts } = await pool.query<{ id: DraftId; owner: MemberId }>(
      "select id, owner_member_id owner from wish_drafts where family_id = $1",
      [familyId],
    );
    return {
      drafts,
      adults: people.filter((p) => p.kind === "adult"),
      kids: people.filter((p) => p.kind === "kid").map((p) => p.id),
      wishes: wishes.map((w) => w.id),
      gifts,
      creator: family?.creator ?? null,
    };
  }

  type Snapshot = Awaited<ReturnType<typeof snapshot>>;
  type Ctx = { familyId: FamilyId; s: Snapshot; me: AdultMember; myUserId: string; n: number };

  const asAdult = (familyId: FamilyId, id: MemberId): AdultMember => ({
    id,
    familyId,
    kind: "adult",
  });

  async function managedBy(me: AdultMember): Promise<MemberId[]> {
    const rows = await db
      .select({ kid: kidManagers.kidMemberId })
      .from(kidManagers)
      .where(eq(kidManagers.managerMemberId, me.id));
    return rows.map((r) => r.kid);
  }

  const anyWish = (c: Ctx) => pick(c.s.wishes) ?? (crypto.randomUUID() as ItemId);
  // Group gifts and bought (#52) need a role on the claim, so they mostly pick, from the (stale)
  // snapshot, a gift where the actor has it, and otherwise any wish.
  const giftWhere = (c: Ctx, has: (g: Snapshot["gifts"][number]) => boolean) =>
    (c.n % 4 !== 0 && pick(c.s.gifts.filter(has))?.itemId) || anyWish(c);
  const organizing = (c: Ctx) => giftWhere(c, (g) => g.organizer === c.me.id);
  /** A list the actor may edit (their own, or a kid's they manage), as of now, or null. */
  async function myList(c: Ctx, owner?: MemberId) {
    return listOfMember(db, owner ?? pick([c.me.id, ...(await managedBy(c.me))])!);
  }
  /** Drafts (#59): mostly ones on a list the actor edits, from the (stale) snapshot. */
  async function myDrafts(c: Ctx) {
    const mine = new Set([c.me.id, ...(await managedBy(c.me))]);
    const drafts = c.n % 4 !== 0 ? c.s.drafts.filter((d) => mine.has(d.owner)) : c.s.drafts;
    const owner = pick(drafts)?.owner;
    const list = owner && (await myList(c, owner));
    return list ? { list, ids: drafts.filter((d) => d.owner === owner).map((d) => d.id) } : null;
  }
  const ops: Record<string, (c: Ctx) => Promise<unknown>> = {
    claim: (c) => claimItem(db, c.me, anyWish(c)),
    unclaim: (c) => unclaimItem(db, c.me, organizing(c), { confirmed: c.n % 2 === 0 }),
    bought: (c) => setBought(db, c.me, organizing(c), c.n % 3 !== 0),
    "open chip-in": (c) => setChipIn(db, c.me, organizing(c), true),
    "close chip-in": (c) => setChipIn(db, c.me, organizing(c), false),
    "chip in": (c) =>
      chipIn(
        db,
        c.me,
        giftWhere(c, (g) => g.open && g.organizer !== c.me.id && g.owner !== c.me.id),
      ),
    "leave chip-in": (c) =>
      leaveChipIn(
        db,
        c.me,
        giftWhere(c, (g) => g.contributors.includes(c.me.id)),
      ),
    "add wish": async (c) => {
      const owner = pick([c.me.id, ...(await managedBy(c.me))])!;
      return withEditableList(db, c.me, { memberId: owner }, (tx, list) =>
        addItem(tx, list, wish(c.n)),
      );
    },
    "edit wish": (c) => {
      const itemId = pick(c.s.wishes);
      if (!itemId) return Promise.resolve(null);
      return withEditableList(db, c.me, { itemId }, (tx, list) =>
        updateItem(tx, list, itemId, wish(c.n, c.n % 3 === 0)),
      );
    },
    "delete wish": (c) => {
      const itemId = pick(c.s.wishes);
      if (!itemId) return Promise.resolve(null);
      return withEditableList(db, c.me, { itemId }, (tx, list) => deleteItem(tx, list, itemId));
    },
    "import drafts": async (c) => {
      const list = await myList(c);
      if (!list) return null;
      const links = [c.n, c.n + 1, c.n % 7].map((k) => `https://shop.example.test/d${k}`);
      return queueImport(db, c.me, list, c.myUserId, {
        links: [...new Set(links)],
        repeats: 0,
        overLimit: 0,
        unusable: 0,
      });
    },
    // Both halves of a lookup, as lookUpDrafts runs them: two transactions, nothing held between.
    "look up drafts": async (c) => {
      const mine = await myDrafts(c);
      if (!mine) return null;
      const { list, ids } = mine;
      const taken = await withDraftWrite(db, c.me, list, (tx) => takeForLookup(tx, list, ids));
      await new Promise((resolve) => setTimeout(resolve, c.n % 5));
      return withDraftWrite(db, c.me, list, async (tx) => {
        for (const { id } of taken ?? []) {
          await fillDraft(tx, list, id, { title: `Found ${c.n}`, priceCents: c.n % 100 });
        }
      });
    },
    "approve draft": async (c) => {
      const mine = await myDrafts(c);
      if (!mine) return null;
      return approveDrafts(db, c.me, mine.list, [{ draftId: pick(mine.ids)!, input: wish(c.n) }]);
    },
    "approve all drafts": async (c) => {
      const mine = await myDrafts(c);
      if (!mine) return null;
      const all = mine.ids.map((draftId, i) => ({ draftId, input: wish(c.n + i) }));
      return approveDrafts(db, c.me, mine.list, all);
    },
    "discard draft": async (c) => {
      const mine = await myDrafts(c);
      if (!mine) return null;
      const { list, ids } = mine;
      return withDraftWrite(db, c.me, list, (tx) => deleteDraft(tx, list, pick(ids)!));
    },
    "add kid": (c) => addKid(db, c.me, `Kid ${c.n}`),
    "rename kid": (c) => renameKid(db, c.me, pick(c.s.kids) ?? c.me.id, `Kid ${c.n}`),
    "remove kid": (c) => removeKid(db, c.me, pick(c.s.kids) ?? c.me.id),
    "rename self": (c) => renameSelf(db, c.me, c.me.id, `Adult ${c.n}`),
    leave: (c) => leaveFamily(db, c.myUserId, c.me.id, null),
    remove: (c) => {
      const creator = c.s.creator ? asAdult(c.familyId, c.s.creator) : c.me;
      return removeMember(db, creator, pick(c.s.adults)?.id ?? c.me.id);
    },
    reset: (c) => rotateInvite(db, c.familyId, c.me.id),
    join: async (c) => {
      const token = await activeInviteToken(db, c.familyId);
      if (!token) return null;
      return joinByInvite(db, await newUser(`Joiner ${c.n}`), token);
    },
  };
  // Weights: mostly ordinary writes, with a steady stream of membership changes.
  const MIX = Object.entries({
    claim: 4,
    unclaim: 3,
    bought: 2,
    "open chip-in": 3,
    "close chip-in": 1,
    "chip in": 4,
    "leave chip-in": 2,
    "add wish": 4,
    "edit wish": 4,
    "delete wish": 2,
    "import drafts": 3,
    "look up drafts": 2,
    "approve draft": 2,
    "approve all drafts": 1,
    "discard draft": 1,
    "add kid": 2,
    "rename kid": 2,
    "remove kid": 1,
    "rename self": 2,
    leave: 1,
    remove: 1,
    reset: 1,
    join: 3,
  }).flatMap(([name, weight]) => Array<string>(weight).fill(name));

  type Tally = { counts: Record<string, number>; errors: string[] };

  /** Leave and remove map a deadlock to "retry": with every writer on one release, never expected. */
  const isRetry = (value: unknown) => (value as { status?: unknown } | null)?.status === "retry";

  async function worker(familyId: FamilyId, until: number, tally: Tally, only?: string[]) {
    while (Date.now() < until) {
      const s = await snapshot(familyId);
      const me = pick(s.adults);
      if (!me) return; // the family is gone
      const op = pick(only ?? MIX)!;
      tally.counts[op] = (tally.counts[op] ?? 0) + 1;
      const n = Math.floor(Math.random() * 1e6);
      try {
        const actor = asAdult(familyId, me.id);
        const result = await ops[op]({ familyId, s, me: actor, myUserId: me.userId!, n });
        if (isRetry(result)) tally.errors.push(`${op}: retry`);
      } catch (error) {
        const pg = ((error as Error).cause ?? error) as { code?: string };
        tally.errors.push(`${op}: ${pg.code ?? ""} ${String(pg)}`);
      }
    }
  }

  async function seedFamily() {
    const founder = await newUser("Ann");
    const { family } = await createFamilyWithOwner(db, founder, FAMILY);
    const token = (await activeInviteToken(db, family.id))!;
    for (const name of ["Ben", "Cleo", "Dev", "Eve"]) {
      await joinByInvite(db, await newUser(name), token);
    }
    return family.id;
  }

  it("never errors, and leaves every invariant intact", async () => {
    const familyId = await seedFamily();
    const tally: Tally = { counts: {}, errors: [] };
    const cascading = () =>
      pool.query<{ bought: number; open: number; contributors: number; drafts: number }>(
        `select (select count(*)::int from claims where family_id = $1 and bought_at is not null) bought,
                (select count(*)::int from claims where family_id = $1 and chip_in_open) open,
                (select count(*)::int from claim_contributors where family_id = $1) contributors,
                (select count(*)::int from wish_drafts where family_id = $1) drafts`,
        [familyId],
      );
    let groups = await cascading();
    // Under a loaded full suite one window can end without contributors or drafts: run up to three
    // more, so the assertions below are about phase 2's cascades, not the machine's speed.
    let windows = 0;
    while (windows++ < 4) {
      const until = Date.now() + PHASE_MS;
      await Promise.all(Array.from({ length: WORKERS }, () => worker(familyId, until, tally)));
      groups = await cascading();
      if (groups.rows[0].contributors > 0 && groups.rows[0].drafts > 0) break;
    }
    const busy = await snapshot(familyId);
    expect(tally.errors).toEqual([]);
    // Phase 2's departures must cascade through group gifts, so there have to be some.
    expect(groups.rows[0].contributors).toBeGreaterThan(0);
    // ... and through drafts (#59).
    expect(groups.rows[0].drafts).toBeGreaterThan(0);
    expect(await invariantViolations(pool)).toEqual([]);

    // Phase 2: everyone leaves, typing the family's name, while the ordinary writes go on, until
    // the last adult deletes the family.
    const leaveAll = async () => {
      for (let round = 0; round < 200; round++) {
        const s = await snapshot(familyId);
        if (s.adults.length === 0) return;
        // Sole managers can't leave while others remain, so their kids go first.
        const leaves: Promise<unknown>[] = [];
        for (const adult of s.adults) {
          const me = asAdult(familyId, adult.id);
          for (const kid of await managedBy(me)) leaves.push(removeKid(db, me, kid));
          leaves.push(leaveFamily(db, adult.userId!, adult.id, FAMILY));
        }
        for (const r of await Promise.allSettled(leaves)) {
          if (r.status === "rejected") {
            const pg = ((r.reason as Error).cause ?? r.reason) as { code?: string };
            tally.errors.push(`leave: ${pg.code ?? ""} ${String(pg)}`);
          } else if (isRetry(r.value)) tally.errors.push("leave: retry");
        }
      }
    };
    const end = Date.now() + PHASE_MS;
    const ordinary = [
      "claim",
      "unclaim",
      "bought",
      "open chip-in",
      "chip in",
      "leave chip-in",
      "add wish",
      "edit wish",
      "delete wish",
      "import drafts",
      "look up drafts",
      "approve draft",
      "approve all drafts",
      "discard draft",
      "rename kid",
    ];
    await Promise.all([
      leaveAll(),
      ...Array.from({ length: WORKERS - 1 }, () => worker(familyId, end, tally, ordinary)),
    ]);

    console.log(
      `stress: phase 1 ${windows} x ${PHASE_MS} ms, ${WORKERS} workers, family at the end of it: ` +
        `${busy.adults.length} adults, ${busy.kids.length} kids, ${busy.wishes.length} wishes, ` +
        `gifts ${JSON.stringify(groups.rows[0])}; ` +
        `operations: ${JSON.stringify(tally.counts)}`,
    );
    expect(tally.errors).toEqual([]);
    expect(await invariantViolations(pool)).toEqual([]);
    expect((await snapshot(familyId)).adults).toEqual([]);
    const leftovers = await pool.query<{ t: string; n: number }>(
      `select 'members' t, count(*)::int n from members where family_id = $1
       union all select 'items', count(*)::int from items where family_id = $1
       union all select 'claims', count(*)::int from claims where family_id = $1
       union all select 'claim_contributors', count(*)::int from claim_contributors
         where family_id = $1
       union all select 'invites', count(*)::int from invites where family_id = $1
       union all select 'kid_managers', count(*)::int from kid_managers where family_id = $1
       union all select 'lists', count(*)::int from lists where family_id = $1
       union all select 'wish_drafts', count(*)::int from wish_drafts where family_id = $1`,
      [familyId],
    );
    expect(leftovers.rows.filter((r) => r.n > 0)).toEqual([]);
  }, 60_000);

  it("ordinary writes share the family lock: none waits for another", async () => {
    const familyId = await seedFamily();
    const s = await snapshot(familyId);
    const [ann, ben] = s.adults.map((a) => asAdult(familyId, a.id));
    const wishes: ItemId[] = [];
    for (let i = 0; i < 100; i++) {
      const owner = i % 2 ? ann : ben;
      const added = await withEditableList(db, owner, { memberId: owner.id }, (tx, list) =>
        addItem(tx, list, wish(i)),
      );
      wishes.push(added!.id);
    }
    const claimer = (i: number) => (i % 2 ? ben : ann);

    // Another ordinary write holds the family lock, uncommitted, the whole time.
    const held = await openSession(testDb);
    await held.client.query("begin");
    await held.client.query("select id from families where id = $1 for share", [familyId]);
    const half = wishes.slice(0, 50);
    const started = performance.now();
    const results = await Promise.all(half.map((w, i) => claimItem(db, claimer(i), w)));
    const concurrentMs = performance.now() - started;
    await held.client.query("commit");
    expect(results.every((r) => r.ok)).toBe(true);

    const rest = wishes.slice(50);
    const t0 = performance.now();
    for (const [i, w] of rest.entries()) await claimItem(db, claimer(i), w);
    const serialMs = performance.now() - t0;
    console.log(
      `benchmark: 50 claims, ${WORKERS + 4}-connection pool, while another write held the family ` +
        `lock: ${concurrentMs.toFixed(0)} ms; 50 claims one after another: ${serialMs.toFixed(0)} ms`,
    );
    const claimed = await pool.query<{ n: number }>(
      "select count(*)::int as n from claims where family_id = $1",
      [familyId],
    );
    expect(claimed.rows[0].n).toBe(100);
  });
});
