// Every membership change (#50) against every ordinary write in the same family, paused between
// every pair of statements. Each case pauses one side after its kth query (k = 1, 2, ... until the
// side finishes first), starts the other side, waits until it is blocked or done, then resumes. So
// every lock either side takes is held, in turn, while the other runs: whatever the lock choreography
// is, a pair of locks taken in opposite orders deadlocks here (40P01) or a check-then-write gap
// lets a write land after the change that ended its right (a constraint error, or an invariant
// broken at rest). Needs a real Postgres server: set TEST_POSTGRES_URL (see README).
import { eq, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
import { members, users } from "@/db/schema";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import {
  blockedOrDone,
  invariantViolations,
  openSession,
  pauseAtQuery,
  settle,
  type Session,
} from "@/db/test-races";
import {
  approveDrafts,
  deleteDraft,
  draftsOnList,
  fillDraft,
  queueImport,
  takeForLookup,
  withDraftWrite,
} from "@/drafts/store";
import { withEditableList, type EditableList } from "@/items/can-edit-list";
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

const FAMILY = "Whitfield";
const WISH = itemInput.parse({
  title: "Wool socks",
  url: "https://shop.example.test/socks",
  price: "",
  note: "",
  image: "",
  priority: false,
});
const TOP_WISH = { ...WISH, title: "Rain boots", priority: true };
const SHOP = "https://shop.example.test";
/** Links as extractLinks hands them to an import. */
const links = (...paths: string[]) => ({
  links: paths.map((path) => `${SHOP}/${path}`),
  repeats: 0,
  overLimit: 0,
  unusable: 0,
});

type Adult = FamilyUser & { member: AdultMember };

/**
 * Ann made the family. Maya is a kid Ann manages; in a "pair" family Ben is in it too and manages
 * Maya with her. Wishes: Ann's `annWish`, Ben's `benWish`, Maya's `kidWish` (claimed by the actor,
 * so it can be unclaimed) and `kidWish2`. Cleo has an account and no family yet.
 *
 * Group gifts (#52), all on Maya's list and open to chip-in: `groupA`, organized by the actor (Ben
 * in a pair, with Ann chipped in); in a pair also `groupB`, Ann's, with Ben chipped in, and
 * `groupC`, Ann's, with nobody in yet. So a leave or removal of Ben cascades through a claim he
 * organizes (taking Ann's chip-in) and through a chip-in of his on someone else's claim.
 *
 * Drafts (#59), imported by the actor: `kidDrafts` on Maya's list (the first already taken for a
 * lookup, so its results can be stored) and `ownDrafts` on the actor's own list. So the family's
 * deletion, the actor's leave or removal and Maya's removal all cascade through drafts.
 */
type Fixture = {
  familyId: FamilyId;
  token: string;
  ann: Adult;
  ben: Adult | null;
  cleo: FamilyUser;
  maya: MemberId;
  annWish: ItemId;
  benWish: ItemId | null;
  kidWish: ItemId;
  kidWish2: ItemId;
  groupA: ItemId;
  groupB: ItemId | null;
  groupC: ItemId | null;
  kidList: EditableList;
  ownList: EditableList;
  kidDrafts: DraftId[];
  ownDrafts: DraftId[];
};

describe.skipIf(!serverUrl)("membership changes vs every write, paused at every query", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let db: Db;
  let a: Session;
  let b: Session;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 8 });
    ({ pool, db } = testDb);
    // Every write below, fixtures included, must hold its family's lock in the right mode.
    await installFamilyLockGuard(db);
    [a, b] = [await openSession(testDb), await openSession(testDb)];
    // The order a cascade visits rows in is the planner's choice. On a small table (Codex's repro)
    // it scans in physical order; this database grows a family per case, which would otherwise
    // switch it to an index on (family_id, user_id) that always puts adults first.
    for (const s of [a, b]) {
      await s.client.query("set enable_indexscan = off; set enable_bitmapscan = off");
    }
  }, 60_000);

  afterEach(async () => {
    expect(await invariantViolations(pool)).toEqual([]);
  });

  afterAll(async () => {
    await testDb?.drop();
  }, 60_000);

  async function user(name: string): Promise<FamilyUser> {
    const [row] = await db
      .insert(users)
      .values({ name, email: `${crypto.randomUUID()}@example.test` })
      .returning();
    return row;
  }

  async function adult(who: FamilyUser, familyId: FamilyId): Promise<Adult> {
    const [row] = await db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.userId, who.id));
    return { ...who, member: { id: row.id, familyId, kind: "adult" } };
  }

  function wishOn(actor: AdultMember, ownerId: MemberId) {
    return withEditableList(db, actor, { memberId: ownerId }, (tx, list) =>
      addItem(tx, list, WISH),
    );
  }

  async function fixture(pair: boolean): Promise<Fixture> {
    const [annUser, benUser, cleo] = await Promise.all([user("Ann"), user("Ben"), user("Cleo")]);
    const { family } = await createFamilyWithOwner(db, annUser, FAMILY);
    const token = (await activeInviteToken(db, family.id))!;
    if (pair) await joinByInvite(db, benUser, token);
    const ann = await adult(annUser, family.id);
    const ben = pair ? await adult(benUser, family.id) : null;
    const maya = (await addKid(db, ann.member, "Maya"))!.id;
    if (ben) {
      // A co-manager link (M2 has no screen for it), added the way a membership change must be:
      // under the family row's membership lock.
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`select set_config('app.family_lock', ${`2:membership:${family.id}`}, true) from families where id = ${family.id} for no key update`,
        );
        await tx.execute(
          sql`insert into kid_managers (family_id, kid_member_id, manager_member_id) values (${family.id}, ${maya}, ${ben.member.id})`,
        );
      });
    }
    // Renaming writes a new version of each adult's row after Maya's, so a DELETE that cascades
    // through the family's members reaches Maya before the adults (Codex's 6616e66 repro).
    for (const who of [ann, ben]) {
      if (who) expect(await renameSelf(db, who.member, who.member.id, `${who.name}!`)).toBe(true);
    }
    const actor = ben ?? ann;
    const annWish = (await wishOn(ann.member, ann.member.id))!.id;
    const benWish = ben ? (await wishOn(ben.member, ben.member.id))!.id : null;
    const kidWish = (await wishOn(actor.member, maya))!.id;
    const kidWish2 = (await wishOn(actor.member, maya))!.id;
    // The actor's claim, to unclaim: Ben on Ann's wish, or (solo) Ann on Maya's.
    const claimed = ben ? annWish : kidWish;
    expect(await claimItem(db, actor.member, claimed)).toEqual({ ok: true });
    const group = async (organizer: Adult, ...inOnIt: Adult[]) => {
      const item = (await wishOn(ann.member, maya))!.id;
      expect(await claimItem(db, organizer.member, item)).toEqual({ ok: true });
      expect(await setChipIn(db, organizer.member, item, true)).toEqual({ ok: true });
      for (const who of inOnIt) expect(await chipIn(db, who.member, item)).toEqual({ ok: true });
      return item;
    };
    const groupA = ben ? await group(ben, ann) : await group(ann);
    const groupB = ben ? await group(ann, ben) : null;
    const groupC = ben ? await group(ann) : null;
    const kidList = (await listOfMember(db, maya))!;
    const ownList = (await listOfMember(db, actor.member.id))!;
    const imported = async (list: EditableList, ...paths: string[]) => {
      const result = await queueImport(db, actor.member, list, actor.id, links(...paths));
      expect(result).toMatchObject({ status: "imported", added: paths.length });
      return (await draftsOnList(db, list)).map((draft) => draft.id);
    };
    const kidDrafts = await imported(kidList, "mug", "kite", "lamp");
    const ownDrafts = await imported(ownList, "boots", "scarf");
    expect(
      await withDraftWrite(db, actor.member, kidList, (tx) =>
        takeForLookup(tx, kidList, [kidDrafts[0]]),
      ),
    ).toHaveLength(1);
    return {
      familyId: family.id,
      token,
      ann,
      ben,
      cleo,
      maya,
      annWish,
      benWish,
      kidWish,
      kidWish2,
      groupA,
      groupB,
      groupC,
      kidList,
      ownList,
      kidDrafts,
      ownDrafts,
    };
  }

  type Op = (sessionDb: Db, fx: Fixture) => Promise<unknown>;

  /** The writes the actor (Ben in a pair family, else Ann) makes, plus Cleo joining. */
  function writes(pair: boolean): Record<string, Op> {
    const actor = (fx: Fixture) => (pair ? fx.ben! : fx.ann);
    const own = (fx: Fixture) => (pair ? fx.benWish! : fx.annWish);
    return {
      "claim a kid's wish": (d, fx) => claimItem(d, actor(fx).member, fx.kidWish2),
      unclaim: (d, fx) => unclaimItem(d, actor(fx).member, pair ? fx.annWish : fx.kidWish),
      "mark your group gift bought": (d, fx) => setBought(d, actor(fx).member, fx.groupA, true),
      "close your group gift to chip-in": (d, fx) =>
        setChipIn(d, actor(fx).member, fx.groupA, false),
      "open your claim to chip-in": (d, fx) =>
        setChipIn(d, actor(fx).member, pair ? fx.annWish : fx.kidWish, true),
      "chip in": (d, fx) => chipIn(d, actor(fx).member, fx.groupC ?? fx.groupA),
      "leave a chip-in": (d, fx) => leaveChipIn(d, actor(fx).member, fx.groupB ?? fx.groupA),
      "unclaim your group gift (confirmed)": (d, fx) =>
        unclaimItem(d, actor(fx).member, fx.groupA, { confirmed: true }),
      "add to the kid's list": (d, fx) =>
        withEditableList(d, actor(fx).member, { memberId: fx.maya }, (tx, list) =>
          addItem(tx, list, WISH),
        ),
      "edit the kid's wish (Top wish)": (d, fx) =>
        withEditableList(d, actor(fx).member, { itemId: fx.kidWish2 }, (tx, list) =>
          updateItem(tx, list, fx.kidWish2, TOP_WISH),
        ),
      "delete the kid's wish": (d, fx) =>
        withEditableList(d, actor(fx).member, { itemId: fx.kidWish2 }, (tx, list) =>
          deleteItem(tx, list, fx.kidWish2),
        ),
      "add to your own list": (d, fx) =>
        withEditableList(d, actor(fx).member, { memberId: actor(fx).member.id }, (tx, list) =>
          addItem(tx, list, WISH),
        ),
      "edit your own wish": (d, fx) =>
        withEditableList(d, actor(fx).member, { itemId: own(fx) }, (tx, list) =>
          updateItem(tx, list, own(fx), TOP_WISH),
        ),
      "rename the kid": (d, fx) => renameKid(d, actor(fx).member, fx.maya, "Maya Rose"),
      "rename yourself": (d, fx) =>
        renameSelf(d, actor(fx).member, actor(fx).member.id, "New name"),
      "add a kid": (d, fx) => addKid(d, actor(fx).member, "Theo"),
      "remove the kid": (d, fx) => removeKid(d, actor(fx).member, fx.maya),
      "reset the invite link": (d, fx) => rotateInvite(d, fx.familyId, actor(fx).member.id),
      "someone joining": (d, fx) => joinByInvite(d, fx.cleo, fx.token as never),
      "import links to the kid's list": (d, fx) =>
        queueImport(d, actor(fx).member, fx.kidList, actor(fx).id, links("tent", "mug")),
      "import links to your own list": (d, fx) =>
        queueImport(d, actor(fx).member, fx.ownList, actor(fx).id, links("tent")),
      "take the kid's drafts for a lookup": (d, fx) =>
        withDraftWrite(d, actor(fx).member, fx.kidList, (tx) =>
          takeForLookup(tx, fx.kidList, fx.kidDrafts),
        ),
      "store a lookup's results": (d, fx) =>
        withDraftWrite(d, actor(fx).member, fx.kidList, (tx) =>
          fillDraft(tx, fx.kidList, fx.kidDrafts[0], { title: "Trail mug", priceCents: 2499 }),
        ),
      "approve a draft on the kid's list": (d, fx) =>
        approveDrafts(d, actor(fx).member, fx.kidList, [{ draftId: fx.kidDrafts[1], input: WISH }]),
      "approve all the kid's drafts": (d, fx) =>
        approveDrafts(
          d,
          actor(fx).member,
          fx.kidList,
          fx.kidDrafts.map((draftId) => ({ draftId, input: WISH })),
        ),
      "approve all your own drafts": (d, fx) =>
        approveDrafts(
          d,
          actor(fx).member,
          fx.ownList,
          fx.ownDrafts.map((draftId) => ({ draftId, input: WISH })),
        ),
      "discard a draft": (d, fx) =>
        withDraftWrite(d, actor(fx).member, fx.kidList, (tx) =>
          deleteDraft(tx, fx.kidList, fx.kidDrafts[2]),
        ),
    };
  }

  const changes: Record<string, { pair: boolean; run: Op }> = {
    "the last adult deleting the family": {
      pair: false,
      run: (d, fx) => leaveFamily(d, fx.ann.id, fx.ann.member.id, FAMILY),
    },
    "the creator removing the co-manager": {
      pair: true,
      run: (d, fx) => removeMember(d, fx.ann.member, fx.ben!.member.id),
    },
    "the co-manager leaving": {
      pair: true,
      run: (d, fx) => leaveFamily(d, fx.ben!.id, fx.ben!.member.id, null),
    },
    "the kid's manager removing the kid": {
      pair: false,
      run: (d, fx) => removeKid(d, fx.ann.member, fx.maya),
    },
  };

  /**
   * Pauses `first` on session A after its kth query, for k = 1, 2, ..., runs `second` on session
   * B until it blocks or finishes, then resumes A. Returns every error either side raised.
   */
  async function everyInterleaving(pair: boolean, first: Op, second: Op) {
    const errors: string[] = [];
    for (let k = 1; ; k++) {
      const fx = await fixture(pair);
      const paused = pauseAtQuery(a.client, k);
      const one = settle(first(a.db, fx));
      const reached = await Promise.race([paused.reached.then(() => true), one.then(() => false)]);
      if (!reached) {
        paused.restore();
        const result = await one;
        if ("error" in result) errors.push(`unpaused: ${result.error}`);
        else if (isRetry(result.value)) errors.push("unpaused: retry");
        return { errors, steps: k - 1 };
      }
      const two = settle(second(b.db, fx));
      await blockedOrDone(pool, b.pid, two);
      paused.release();
      for (const [side, result] of [
        ["paused", await one],
        ["other", await two],
      ] as const) {
        if ("error" in result) errors.push(`k=${k} ${side}: ${result.error}`);
        // A leave or removal maps a deadlock to "retry": on one release that is never expected.
        else if (isRetry(result.value)) errors.push(`k=${k} ${side}: retry`);
      }
      const broken = await invariantViolations(pool);
      if (broken.length > 0) errors.push(`k=${k}: ${JSON.stringify(broken)}`);
    }
  }

  function isRetry(value: unknown) {
    return (value as { status?: unknown } | null)?.status === "retry";
  }

  for (const [changeName, change] of Object.entries(changes)) {
    describe(changeName, () => {
      for (const [writeName, write] of Object.entries(writes(change.pair))) {
        it(`vs ${writeName}, each side paused at every query`, async () => {
          const writeFirst = await everyInterleaving(change.pair, write, change.run);
          const changeFirst = await everyInterleaving(change.pair, change.run, write);
          expect({ writeFirst: writeFirst.errors, changeFirst: changeFirst.errors }).toEqual({
            writeFirst: [],
            changeFirst: [],
          });
          expect(writeFirst.steps).toBeGreaterThan(0);
          expect(changeFirst.steps).toBeGreaterThan(0);
        }, 120_000);
      }
    });
  }
});
