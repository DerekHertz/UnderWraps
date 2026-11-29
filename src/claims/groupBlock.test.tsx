// @vitest-environment jsdom
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MyListEditor } from "@/app/my-list/MyListEditor";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { claims } from "@/db/schema";
import {
  addAdult,
  addItem,
  addKid,
  claim,
  contribute,
  createFamily,
  type TestMember,
} from "@/db/test-fixtures";
import {
  getGiverList,
  getListView,
  type GiverListView,
  type ItemClaim,
  type ListView,
} from "@/lists/listView";
import { claimedBy, claimedByMe, type Claim } from "@/ui/claim";
import { ClaimSlot } from "@/ui/ClaimSlot";
import { clothFor } from "@/ui/cloth/cloth";

// The opened wish's group block (#77): everyone in a group gift beside a bundle in their own cloth.
// It's for the people in the group only. The owner's list must not change by a character however
// many chip in, the owner's DTO gains nothing, and the cloths reach the client without the ids they
// come from. Fake people only.

vi.mock("@/items/actions", () => ({ saveItem: vi.fn(), removeItem: vi.fn() }));
vi.mock("@/drafts/actions", () => ({ approveDraft: vi.fn() }));
vi.mock("@/links/actions", () => ({ previewLink: vi.fn() }));

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

const WISH_KEYS = ["id", "imageUrl", "note", "priceCents", "priority", "title", "url"];

/** Ann's list; Ben organizes her V60 as a group gift and Cal, Dee and Eve chip in. Fay stays out. */
async function groupGift() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  const ben = await addAdult(db, familyId, "Ben Okafor");
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  const dee = await addAdult(db, familyId, "Aunt Dee Marlowe");
  const eve = await addAdult(db, familyId, "Eve Featherstonehaugh-Ellsworth");
  const fay = await addAdult(db, familyId, "Fay Lindqvist");
  const v60 = await addItem(db, ann, { title: "Hario V60 kit", priceCents: 34_00, priority: true });
  const socks = await addItem(db, ann, { title: "Merino socks" });
  return { ann, ben, cal, dee, eve, fay, v60, socks };
}

async function organize(
  itemId: Awaited<ReturnType<typeof groupGift>>["v60"],
  owner: TestMember,
  organizer: TestMember,
  joiners: TestMember[],
) {
  const [row] = await claim(db, itemId, owner, organizer.id);
  await db.update(claims).set({ chipInOpen: true }).where(eq(claims.id, row.id));
  for (const joiner of joiners) await contribute(db, row, joiner.id);
  return row;
}

/** Ann's own list, as /my-list renders it. */
async function ownerMarkup(ann: TestMember) {
  const view = await getListView(db, ann, ann.id);
  if (view?.viewerIs !== "owner") throw new Error("expected the owner's view");
  return renderToStaticMarkup(<MyListEditor items={view.items} cloth={clothFor(ann.id)} />);
}

function claimOf(c: ItemClaim | null): Claim {
  if (!c) return { status: "open" };
  return c.byMe ? claimedByMe(c).claim : claimedBy(c.claimerName, c).claim;
}

/** The opened wish's claim controls for `itemId`, as /members/[id] hands them to the sheet. */
function slotMarkup(list: GiverListView, itemId: string) {
  const item = list.items.find((i) => i.id === itemId)!;
  return renderToStaticMarkup(
    <ClaimSlot
      claim={claimOf(item.claim)}
      people={list.groupPeople[item.id] ?? null}
      ownerName="Ann Whitfield"
    />,
  );
}

function parse(html: string) {
  return new DOMParser().parseFromString(html, "text/html");
}

function wishKeys(view: ListView | null) {
  return (view?.items ?? []).map((item) => Object.keys(item).sort());
}

describe("the group block", () => {
  it("leaves the owner's markup and DTO unchanged with several contributors", async () => {
    const g = await groupGift();
    const before = await ownerMarkup(g.ann);
    const dtoBefore = JSON.stringify(await getListView(db, g.ann, g.ann.id));

    const row = await organize(g.v60, g.ann, g.ben, [g.cal, g.dee, g.eve]);
    const grouped = await ownerMarkup(g.ann);
    await db.update(claims).set({ boughtAt: new Date() }).where(eq(claims.id, row.id));
    const bought = await ownerMarkup(g.ann);
    const ownerView = await getListView(db, g.ann, g.ann.id);

    expect(grouped).toBe(before);
    expect(bought).toBe(before);
    // The owner's DTO gained no field, and nothing in it changed.
    expect(JSON.stringify(ownerView)).toBe(dtoBefore);
    expect(Object.keys(ownerView!).sort()).toEqual(["items", "owner", "viewerIs"]);
    for (const keys of wishKeys(ownerView)) expect(keys).toEqual(WISH_KEYS);
    // And the owner never gets the giver's view, so never its group people.
    expect(await getGiverList(db, g.ann, g.ann.id)).toBeNull();

    // No name or cloth of anyone in the group reaches the owner's markup.
    for (const name of ["Ben", "Cal", "Dee", "Eve"]) expect(bought).not.toContain(name);
    for (const who of [g.ben, g.cal, g.dee, g.eve]) {
      const { pattern, dye } = clothFor(who.id);
      if (`${pattern}-${dye}` === `${clothFor(g.ann.id).pattern}-${clothFor(g.ann.id).dye}`)
        continue;
      expect(bought).not.toContain(`data-cloth="${pattern}-${dye}"`);
    }
    expect(parse(bought).querySelector(".group-block, [data-person]")).toBeNull();

    // The control: the same group does show, to someone in it.
    const cal = (await getGiverList(db, g.cal, g.ann.id))!;
    expect(parse(slotMarkup(cal, g.v60)).querySelectorAll("[data-person]")).toHaveLength(4);
  });

  it("gives the people in the group each name and cloth, organizer first, and never an id", async () => {
    const g = await groupGift();
    await organize(g.v60, g.ann, g.ben, [g.cal, g.dee, g.eve]);
    await claim(db, g.socks, g.ann, g.ben.id);

    for (const viewer of [g.ben, g.cal, g.eve]) {
      const list = (await getGiverList(db, viewer, g.ann.id))!;
      expect(Object.keys(list.groupPeople)).toEqual([g.v60]);
      expect(list.groupPeople[g.v60]).toEqual(
        [g.ben, g.cal, g.dee, g.eve].map((who, i) => ({
          name: [
            "Ben Okafor",
            "Cal Whitfield",
            "Aunt Dee Marlowe",
            "Eve Featherstonehaugh-Ellsworth",
          ][i],
          cloth: clothFor(who.id),
          you: who.id === viewer.id,
        })),
      );
      const json = JSON.stringify(list.groupPeople);
      for (const who of [g.ann, g.ben, g.cal, g.dee, g.eve, g.fay])
        expect(json).not.toContain(who.id);
      expect(json).not.toMatch(/memberId|"id"/);
    }

    // Fay isn't in it: no people, so no names and no cloths that would say who.
    const fay = (await getGiverList(db, g.fay, g.ann.id))!;
    expect(fay.groupPeople).toEqual({});
    const html = slotMarkup(fay, g.v60);
    expect(parse(html).querySelector(".group-block")).toBeNull();
    expect(html).toContain("Group gift · 4 in");
    expect(html).not.toMatch(/Cal|Dee|Eve/);
  });

  it("draws each person's bundle in their own cloth beside their name, the viewer as You", async () => {
    const g = await groupGift();
    await organize(g.v60, g.ann, g.ben, [g.cal, g.dee, g.eve]);
    const list = (await getGiverList(db, g.cal, g.ann.id))!;
    const doc = parse(slotMarkup(list, g.v60));

    const block = doc.querySelector(".group-block")!;
    expect(block.querySelector("h3")!.textContent).toBe("Group gift · 4 in · you're in");
    const people = [...block.querySelectorAll("li[data-person]")];
    expect(people.map((li) => li.textContent)).toEqual([
      "Ben Okafor",
      "You",
      "Dee Marlowe",
      "Eve Featherstonehaugh-Ellsworth",
    ]);
    people.forEach((li, i) => {
      const { pattern, dye } = clothFor([g.ben, g.cal, g.dee, g.eve][i].id);
      const svg = li.querySelector("svg.bundle")!;
      expect(svg.getAttribute("data-cloth")).toBe(`${pattern}-${dye}`);
      expect(svg.getAttribute("aria-hidden")).toBe("true");
    });
    // The block says the count, so the chip above doesn't say it again.
    expect(doc.querySelector(".group-tag")).toBeNull();
    expect(doc.body.textContent).not.toContain("In on it");
  });

  it("shows a manager their kid's group gift as it shows any giver", async () => {
    const familyId = await createFamily(db, "Whitfield");
    const ann = await addAdult(db, familyId, "Ann Whitfield");
    const ben = await addAdult(db, familyId, "Ben Okafor");
    const cal = await addAdult(db, familyId, "Cal Whitfield");
    const maya = await addKid(db, familyId, [ann.id], "Maya");
    const lego = await addItem(db, maya, { title: "LEGO botanical set" });
    await organize(lego, maya, ben, [ann, cal]);

    const list = (await getGiverList(db, ann, maya.id))!;
    expect(list.groupPeople[lego]?.map((p) => [p.name, p.you])).toEqual([
      ["Ben Okafor", false],
      ["Ann Whitfield", true],
      ["Cal Whitfield", false],
    ]);
    const names = [...parse(slotMarkup(list, lego)).querySelectorAll("[data-person]")].map(
      (li) => li.textContent,
    );
    expect(names).toEqual(["Ben Okafor", "You", "Cal Whitfield"]);
  });
});
