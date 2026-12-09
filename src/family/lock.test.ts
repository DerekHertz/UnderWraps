// The family lock rule (./lock.ts), enforced: with the guard trigger installed
// (src/db/test-family-lock.ts), the database rejects any write to a family's rows by a transaction
// that doesn't hold that family's row in the mode the write needs. Every app writer runs here once
// under it, and a source scan pins which modules write family rows at all, so a new writer can't
// skip the rule unnoticed. The races themselves are in ./interleavings.postgres.test.ts,
// ./leave.postgres.test.ts and ./stress.postgres.test.ts.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { eq } from "drizzle-orm";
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
import type { InviteToken } from "@/db/ids";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { members, users, wishDrafts } from "@/db/schema";
import { addAdult, createFamily } from "@/db/test-fixtures";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import {
  approveDrafts,
  deleteDraft,
  draftsOnList,
  fillDraft,
  queueImport,
  takeForLookup,
  withDraftWrite,
} from "@/drafts/store";
import { withEditableList } from "@/items/can-edit-list";
import { itemInput } from "@/items/input";
import { addItem, deleteItem, listOfMember, updateItem } from "@/items/store";
import { addKid, removeKid, renameKid } from "@/kids/store";
import { backfillPreviews } from "@/links/backfill";
import { seedList } from "@/lists/testSeed";
import { offListInput } from "@/off-list/input";
import { addOffListGift, deleteOffListGift, updateOffListGift } from "@/off-list/store";
import { offListGiftsVisibleTo } from "@/db/off-list-gifts";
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
import { uncappedFamily } from "./test-create";

const WISH = itemInput.parse({
  title: "Wool socks",
  url: "https://shop.example.test/socks",
  price: "",
  note: "",
  image: "",
  priority: false,
});

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
  await installFamilyLockGuard(db);
}, 30_000);
afterAll(async () => {
  await db.$client.close();
});

async function user(name: string): Promise<FamilyUser> {
  const [row] = await db
    .insert(users)
    .values({ name, email: `${crypto.randomUUID()}@example.test` })
    .returning();
  return row;
}

async function adultOf(who: FamilyUser): Promise<AdultMember> {
  const [row] = await db
    .select({ id: members.id, familyId: members.familyId })
    .from(members)
    .where(eq(members.userId, who.id));
  return { id: row.id, familyId: row.familyId, kind: "adult" };
}

async function guardError(write: Promise<unknown>) {
  const error = await write.then(
    () => null,
    (e: unknown) => (e as Error).cause ?? e,
  );
  return (error as { hint?: string } | null)?.hint ?? null;
}

describe("the family lock guard", () => {
  it("rejects a write to a family's rows made without its lock", async () => {
    const familyId = await createFamily(db);
    expect(await guardError(addAdult(db, familyId))).toBe("family_lock_guard");
  });

  it("rejects a membership change made under the ordinary write lock", async () => {
    const ann = await user("Ann");
    const { family } = await uncappedFamily(db, ann, "Whitfield");
    const me = await adultOf(ann);
    const deleting = withFamilyWrite(db, family.id, "write", (tx) =>
      tx.delete(members).where(eq(members.id, me.id)),
    );
    expect(await guardError(deleting)).toBe("family_lock_guard");
  });

  it("lets the ordinary write lock rename a member, and nothing else about them", async () => {
    const [ann, dee] = [await user("Ann"), await user("Dee")];
    const { family } = await uncappedFamily(db, ann, "Whitfield");
    const me = await adultOf(ann);
    const ordinary = (set: Partial<typeof members.$inferInsert>) =>
      withFamilyWrite(db, family.id, "write", (tx) =>
        tx.update(members).set(set).where(eq(members.id, me.id)),
      );
    expect(await guardError(ordinary({ displayName: "Annie" }))).toBeNull();
    // Handing the membership to another account is a membership change, rename or not.
    expect(await guardError(ordinary({ userId: dee.id }))).toBe("family_lock_guard");
    expect(await guardError(ordinary({ userId: dee.id, displayName: "Dee" }))).toBe(
      "family_lock_guard",
    );
    const reassigning = withFamilyWrite(db, family.id, "membership", (tx) =>
      tx.update(members).set({ userId: dee.id }).where(eq(members.id, me.id)),
    );
    expect(await guardError(reassigning)).toBeNull();
  });

  it("rejects a draft write made without its family's lock", async () => {
    const ann = await user("Ann");
    const { family } = await uncappedFamily(db, ann, "Whitfield");
    const list = (await listOfMember(db, (await adultOf(ann)).id))!;
    const draft = { listId: list.id, ownerMemberId: list.memberId, familyId: family.id };
    const unlocked = db.insert(wishDrafts).values({ ...draft, url: "https://shop.example.test/a" });
    expect(await guardError(unlocked)).toBe("family_lock_guard");
    const locked = withFamilyWrite(db, family.id, "write", (tx) =>
      tx.insert(wishDrafts).values({ ...draft, url: "https://shop.example.test/b" }),
    );
    expect(await guardError(locked)).toBeNull();
  });

  it("rejects a write under another family's lock", async () => {
    const [ann, cal] = [await user("Ann"), await user("Cal")];
    const { family: whitfields } = await uncappedFamily(db, ann, "Whitfield");
    await createFamilyWithOwner(db, cal, "Others");
    const theirs = await adultOf(cal);
    const writing = withFamilyWrite(db, whitfields.id, "membership", (tx) =>
      tx.update(members).set({ displayName: "Renamed" }).where(eq(members.id, theirs.id)),
    );
    expect(await guardError(writing)).toBe("family_lock_guard");
  });

  it("lets every app writer through: each holds its family's lock in the right mode", async () => {
    const [annUser, benUser, cleoUser] = [await user("Ann"), await user("Ben"), await user("Cleo")];
    const { family } = await uncappedFamily(db, annUser, "Whitfield");
    const token = (await activeInviteToken(db, family.id))! as InviteToken;
    expect(await joinByInvite(db, benUser, token)).toMatchObject({ status: "member" });
    expect(await joinByInvite(db, cleoUser, token)).toMatchObject({ status: "member" });
    const [ann, ben, cleo] = [
      await adultOf(annUser),
      await adultOf(benUser),
      await adultOf(cleoUser),
    ];

    expect(await rotateInvite(db, family.id, ben.id)).toEqual(expect.any(String));
    const maya = (await addKid(db, ann, "Maya"))!;
    expect(await renameKid(db, ann, maya.id, "Maya Rose")).toBe(true);
    expect(await renameSelf(db, ben, ben.id, "Benjamin")).toBe(true);

    const kidWish = await withEditableList(db, ann, { memberId: maya.id }, (tx, list) =>
      addItem(tx, list, WISH),
    );
    const benWish = await withEditableList(db, ben, { memberId: ben.id }, (tx, list) =>
      addItem(tx, list, WISH),
    );
    expect(
      await withEditableList(db, ann, { itemId: kidWish!.id }, (tx, list) =>
        updateItem(tx, list, kidWish!.id, { ...WISH, priority: true }),
      ),
    ).toBe(true);
    expect(await claimItem(db, ann, benWish!.id)).toEqual({ ok: true });
    expect(await unclaimItem(db, ann, benWish!.id)).toEqual({ ok: true });
    expect(await claimItem(db, cleo, kidWish!.id)).toEqual({ ok: true });

    // Bought and group gifts (#52): each organizer switch, contributors in and out, and the
    // confirmed unclaim that takes the contributors with it.
    const kid = kidWish!.id;
    expect(await setChipIn(db, cleo, kid, true)).toEqual({ ok: true });
    expect(await chipIn(db, ben, kid)).toEqual({ ok: true });
    expect(await unclaimItem(db, cleo, kid)).toMatchObject({ reason: "confirm", contributors: 1 });
    expect(await unclaimItem(db, cleo, kid, { confirmed: true })).toEqual({ ok: true });
    expect(await claimItem(db, cleo, benWish!.id)).toEqual({ ok: true });
    expect(await setBought(db, cleo, benWish!.id, true)).toEqual({ ok: true });
    expect(await setChipIn(db, cleo, benWish!.id, true)).toEqual({ ok: true });
    expect(await chipIn(db, ann, benWish!.id)).toEqual({ ok: true });
    expect(await leaveChipIn(db, ann, benWish!.id)).toEqual({ ok: true });
    expect(await chipIn(db, ann, benWish!.id)).toEqual({ ok: true });
    expect(await setChipIn(db, cleo, benWish!.id, false)).toEqual({ ok: true });
    expect(await setBought(db, cleo, benWish!.id, false)).toEqual({ ok: true });

    // Drafts (#59): import, both halves of a lookup, approve one, discard one, approve the rest.
    // Each list keeps a draft, so removing Maya and deleting the family cascade through them.
    const links = (...paths: string[]) => ({
      links: paths.map((path) => `https://shop.example.test/${path}`),
      repeats: 0,
      overLimit: 0,
      unusable: 0,
    });
    for (const [editor, editorUser, owner] of [
      [ann, annUser, maya.id],
      [ben, benUser, ben.id],
    ] as const) {
      const list = (await listOfMember(db, owner))!;
      expect(
        await queueImport(db, editor, list, editorUser.id, links("mug", "kite", "lamp", "tent")),
      ).toMatchObject({ status: "imported", added: 4 });
      const [mug, kite, lamp] = (await draftsOnList(db, list)).map((draft) => draft.id);
      expect(
        await withDraftWrite(db, editor, list, (tx) => takeForLookup(tx, list, [mug, kite])),
      ).toHaveLength(2);
      await withDraftWrite(db, editor, list, (tx) =>
        fillDraft(tx, list, mug, { title: "Trail mug", priceCents: 2499 }),
      );
      expect(await approveDrafts(db, editor, list, [{ draftId: mug, input: WISH }])).toBe(1);
      expect(await withDraftWrite(db, editor, list, (tx) => deleteDraft(tx, list, kite))).toBe(
        true,
      );
      expect(await approveDrafts(db, editor, list, [{ draftId: lamp, input: WISH }])).toBe(1);
      expect(await draftsOnList(db, list)).toHaveLength(1);
    }
    // The link details backfill (#98) fills the wishes' empty prices, each under its family's lock.
    const backfilled = await backfillPreviews(db, {
      apply: true,
      lookup: async () => ({ priceCents: 1299 }),
      sleep: async () => {},
    });
    expect(backfilled.wishes.filter((w) => w.outcome === "filled").length).toBeGreaterThan(0);
    // Deleting a group gift's wish cascades to its claim and contributors, an ordinary write too.
    expect(await claimItem(db, cleo, kid)).toEqual({ ok: true });
    expect(await setChipIn(db, cleo, kid, true)).toEqual({ ok: true });
    expect(await chipIn(db, ben, kid)).toEqual({ ok: true });
    expect(
      await withEditableList(db, ann, { itemId: kidWish!.id }, (tx, list) =>
        deleteItem(tx, list, kidWish!.id),
      ),
    ).toBe(true);
    const seeded = await seedList(db, cleo, {
      items: [{ ...WISH, priority: false }],
      kids: [{ name: "Theo", items: [] }],
    });
    expect(seeded.kidIds).toHaveLength(1);
    // Gifts bought off a list (DER-90): recorded, edited and deleted under the lock, and one for
    // Maya goes with her when she is removed.
    const socks = offListInput.parse({ title: "Wool socks", url: "", note: "" });
    expect(await addOffListGift(db, ben, maya.id, socks)).toBe(true);
    expect(await addOffListGift(db, ben, ann.id, socks)).toBe(true);
    const [offList] = await offListGiftsVisibleTo(db, cleo.id, ann.id);
    expect(await updateOffListGift(db, ben, offList.id, socks)).toBe(true);
    expect(await deleteOffListGift(db, ben, offList.id)).toBe(true);
    expect(await removeKid(db, ann, maya.id)).toBe(true);
    expect(await removeKid(db, cleo, seeded.kidIds[0])).toBe(true);

    // Removing Cleo cascades through her group gift on Ben's wish, Ann's chip-in included.
    expect(await removeMember(db, ann, cleo.id)).toEqual({ status: "removed" });
    expect(await leaveFamily(db, annUser.id, ann.id, null)).toEqual({ status: "left" });
    expect(await leaveFamily(db, benUser.id, ben.id, "Whitfield")).toEqual({
      status: "family_deleted",
    });
  });
});

describe("which modules write family rows", () => {
  // Every write to these tables must run inside lockFamily or withFamilyWrite (./lock.ts). These
  // are the modules that write them today; each writer in them runs in the test above. A new one
  // belongs here only once its writes take the family lock and it has a case above.
  const WRITERS = [
    "src/account/store.ts",
    "src/claims/store.ts",
    "src/db/test-fixtures.ts", // test data, written before any race starts
    "src/drafts/store.ts", // called only inside withDraftWrite (withEditableList)
    "src/family/store.ts",
    "src/items/store.ts", // called only inside withEditableList (./can-edit-list.ts) or the seed
    "src/kids/store.ts",
    "src/links/backfill.ts", // pnpm backfill:previews (#98): each wish inside withFamilyWrite
    // Backfill test data: wish edits inside withFamilyWrite; legacy rows into a scratch database
    // at migration 0006, with no guard trigger.
    "src/links/test-backfill-shop.ts",
    "src/lists/testSeed.ts",
    "src/off-list/store.ts",
  ];
  const TABLES = [
    "families",
    "members",
    "lists",
    "items",
    "claims",
    "claimContributors|claim_contributors",
    "wishDrafts|wish_drafts",
    "offListGifts|off_list_gifts",
    "invites",
    "kidManagers|kid_managers",
  ].join("|");
  const WRITE = new RegExp(
    String.raw`\.(insert|update|delete)\(\s*(${TABLES})\b|\b(insert\s+into|update|delete\s+from)\s+"?(${TABLES})"?\s+(\(|set\b|where\b|values\b)`,
    "i",
  );

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  }

  it("is exactly the known set", () => {
    const root = join(__dirname, "..", "..");
    const writers = sources(join(root, "src"))
      .filter((path) => WRITE.test(readFileSync(path, "utf8")))
      .map((path) => relative(root, path).replaceAll("\\", "/"))
      .sort();
    expect(writers).toEqual(WRITERS);
  });
});
