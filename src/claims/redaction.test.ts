import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { eq } from "drizzle-orm";
import { claims } from "@/db/schema";
import type { ClaimId } from "@/db/ids";
import {
  addAdult,
  addItem,
  addKid,
  claim,
  contribute,
  createFamily,
  type TestMember,
} from "@/db/test-fixtures";
import { getListView, type OwnerListView, type ViewerListView } from "@/lists/listView";
import { redactForViewer } from "./redaction";

// What each viewer gets of a list's claims, through getListView on a fresh PGlite database (fake
// people only). The owner's view is checked by walking every key and every string it carries.

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

/** The Whitfields: Ann and Ben and Cal, and Maya, a kid Ann manages. */
async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  const ben = await addAdult(db, familyId, "Ben Okafor");
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  const maya = await addKid(db, familyId, [ann.id], "Maya");
  return { ann, ben, cal, maya };
}

/** `claimer` claims a new wish on `owner`'s list; returns the item and the claim row's id. */
async function claimed(owner: TestMember, claimer: TestMember, title = "Hario V60 kit") {
  const itemId = await addItem(db, owner, { title });
  const [row] = await claim(db, itemId, owner, claimer.id);
  return { itemId, claimId: row.id };
}

/**
 * `claimer` organizes a group gift on `owner`'s list: bought, still open to chip-in, with each of
 * `contributors` in.
 */
async function groupGift(
  owner: TestMember,
  claimer: TestMember,
  contributors: TestMember[],
  title = "Stand mixer",
) {
  const itemId = await addItem(db, owner, { title });
  const [row] = await claim(db, itemId, owner, claimer.id);
  await db
    .update(claims)
    .set({ boughtAt: new Date(), chipInOpen: true })
    .where(eq(claims.id, row.id));
  for (const c of contributors) await contribute(db, row, c.id);
  return { itemId, claimId: row.id };
}

/** Claim data in any spelling: the claim itself, bought state, chip-in and its contributors. */
const CLAIM_WORDS = /claim|bought|chip|group|contribut/i;

/** Every object key anywhere in `value`. */
function allKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(allKeys);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, v]) => [key, ...allKeys(v)]);
}

describe("redactForViewer", () => {
  it("owner view contains no claim fields", async () => {
    const { ann, ben } = await whitfields();
    const { claimId } = await claimed(ann, ben);
    await addItem(db, ann, { title: "Merino socks" });

    const view = await getListView(db, ann, ann.id);

    expect(view?.items.map((i) => i.title)).toEqual(["Hario V60 kit", "Merino socks"]);
    expect(allKeys(view).filter((key) => /claim/i.test(key))).toEqual([]);
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/claim/i);
    expect(json).not.toContain("Ben Okafor");
    expect(json).not.toContain(ben.id);
    expect(json).not.toContain(claimId);
    expect(view?.viewerIs).toBe("owner");
  });

  it("owner view has no bought, chip-in or contributor data", async () => {
    const { ann, ben, cal } = await whitfields();
    const { claimId } = await groupGift(ann, ben, [cal]);

    const view = await getListView(db, ann, ann.id);

    expect(view?.items.map((i) => i.title)).toEqual(["Stand mixer"]);
    expect(allKeys(view).filter((key) => CLAIM_WORDS.test(key))).toEqual([]);
    const json = JSON.stringify(view);
    expect(json).not.toMatch(CLAIM_WORDS);
    for (const leak of ["Ben Okafor", "Cal Whitfield", ben.id, cal.id, claimId]) {
      expect(json).not.toContain(leak);
    }
    expect(view?.viewerIs).toBe("owner");
  });

  it("owner view stays claim-free even when claims were loaded for it", async () => {
    const { ann, ben, cal } = await whitfields();
    const { itemId } = await claimed(ann, ben);
    const loaded = (await getListView(db, ben, ann.id)) as ViewerListView;

    // As if the claim read had returned the owner's claims: redaction alone must still drop them.
    const view = redactForViewer(
      {
        owner: loaded.owner,
        items: loaded.items,
        claims: [
          {
            id: crypto.randomUUID() as ClaimId,
            itemId,
            claimerMemberId: ben.id,
            claimerName: "Ben Okafor",
            bought: true,
            chipInOpen: true,
            contributors: [{ memberId: cal.id, name: "Cal Whitfield" }],
          },
        ],
      },
      ann,
    );

    expect(allKeys(view).filter((key) => CLAIM_WORDS.test(key))).toEqual([]);
    const json = JSON.stringify(view);
    expect(json).not.toMatch(CLAIM_WORDS);
    expect(json).not.toContain("Ben Okafor");
    expect(json).not.toContain("Cal Whitfield");
    expect(view.viewerIs).toBe("owner");
  });

  it("manager sees claims on kid list", async () => {
    const { ann, ben, maya } = await whitfields();
    await claimed(maya, ben, "LEGO treehouse");
    await claimed(maya, ann, "Paint set");
    await addItem(db, maya, { title: "Kite" });

    const view = await getListView(db, ann, maya.id);

    expect(view?.viewerIs).toBe("family");
    expect(view?.items).toEqual([
      expect.objectContaining({
        title: "LEGO treehouse",
        claim: {
          id: expect.any(String),
          byMe: false,
          claimerName: "Ben Okafor",
          bought: false,
          group: null,
        },
      }),
      expect.objectContaining({
        title: "Paint set",
        claim: {
          id: expect.any(String),
          byMe: true,
          claimerName: "Ann Whitfield",
          bought: false,
          group: null,
        },
      }),
      expect.objectContaining({ title: "Kite", claim: null }),
    ]);
  });

  it("other member sees claimedBy and byMe correctly", async () => {
    const { ann, ben, cal } = await whitfields();
    await claimed(ann, ben, "Hario V60 kit");
    await addItem(db, ann, { title: "Merino socks" });

    const asBen = await getListView(db, ben, ann.id);
    const asCal = await getListView(db, cal, ann.id);

    expect(asBen?.items.map((i) => ("claim" in i ? i.claim : "absent"))).toEqual([
      { id: expect.any(String), byMe: true, claimerName: "Ben Okafor", bought: false, group: null },
      null,
    ]);
    expect(asCal?.items.map((i) => ("claim" in i ? i.claim : "absent"))).toEqual([
      {
        id: expect.any(String),
        byMe: false,
        claimerName: "Ben Okafor",
        bought: false,
        group: null,
      },
      null,
    ]);
    // Who claimed is a name, never an id.
    expect(JSON.stringify(asCal)).not.toContain(ben.id);
  });

  it("manager sees bought and group gifts on kid list", async () => {
    const { ann, ben, cal, maya } = await whitfields();
    await groupGift(maya, ben, [cal], "LEGO treehouse");

    const view = await getListView(db, ann, maya.id);

    expect(view?.items).toEqual([
      expect.objectContaining({
        title: "LEGO treehouse",
        claim: {
          id: expect.any(String),
          byMe: false,
          claimerName: "Ben Okafor",
          bought: true,
          group: { open: true, count: 2, imIn: false, names: null },
        },
      }),
    ]);
  });

  it("everyone sees how many are in; only the people in it see who", async () => {
    const { ann, ben, cal } = await whitfields();
    const dee = await addAdult(db, ann.familyId, "Dee Whitfield");
    await groupGift(ann, ben, [cal], "Stand mixer");

    const [asBen, asCal, asDee] = await Promise.all(
      [ben, cal, dee].map((viewer) => getListView(db, viewer, ann.id)),
    );
    const claimOf = (view: typeof asBen) => (view as ViewerListView).items[0].claim;

    const names = ["Ben Okafor", "Cal Whitfield"];
    expect(claimOf(asBen)).toEqual({
      id: expect.any(String),
      byMe: true,
      claimerName: "Ben Okafor",
      bought: true,
      group: { open: true, count: 2, imIn: false, names },
    });
    expect(claimOf(asCal)).toEqual({
      id: expect.any(String),
      byMe: false,
      claimerName: "Ben Okafor",
      bought: true,
      group: { open: true, count: 2, imIn: true, names },
    });
    expect(claimOf(asDee)).toEqual({
      id: expect.any(String),
      byMe: false,
      claimerName: "Ben Okafor",
      bought: true,
      group: { open: true, count: 2, imIn: false, names: null },
    });
    // Never an id, and the names only to the people in it.
    expect(JSON.stringify(asDee)).not.toContain("Cal Whitfield");
    expect(JSON.stringify([asBen, asCal, asDee])).not.toContain(cal.id);
  });

  it("types keep the views apart: a viewer's list is not an owner's, and owners' wishes have no claim", () => {
    const viewer: ViewerListView = { viewerIs: "family", owner: null!, items: [] };
    // @ts-expect-error a ViewerListView can't be passed off as an OwnerListView
    const owner: OwnerListView = viewer;
    // @ts-expect-error an owner's wish has no claim field to read
    const read = (item: OwnerListView["items"][number]) => item.claim;
    expect([owner, read]).toHaveLength(2);
  });
});
