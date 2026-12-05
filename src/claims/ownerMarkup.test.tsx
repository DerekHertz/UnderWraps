// @vitest-environment jsdom
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { claims } from "@/db/schema";
import { addAdult, addItem, claim, contribute, createFamily } from "@/db/test-fixtures";
import { getGiverList, getListView, type GiverListView } from "@/lists/listView";
import { GiverBundle } from "@/ui/bundle/GiverBundle";
import { Pile } from "@/ui/bundle/Pile";
import { giverWrap } from "@/ui/bundle/wrap";
import { claimedBy, claimedByMe } from "@/ui/claim";
import { clothFor } from "@/ui/cloth/cloth";
import { MyListEditor } from "@/app/my-list/MyListEditor";

// The original design's hard rule (#71): the owner sees every wish open, in their own cloth, whatever has happened
// to it. The owner's page is rendered from the owner DTO (getListView, as /my-list reads it) on a
// fresh PGlite database, with nothing claimed, then claimed, then bought as a group gift with a
// contributor, and the markup must not change by a single character. Rendered to static markup, as
// the server sends it, so React's own ids are the same from one render to the next. Fake people only.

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

async function whitfields() {
  const familyId = await createFamily(db, "Whitfield");
  const ann = await addAdult(db, familyId, "Ann Whitfield");
  const ben = await addAdult(db, familyId, "Ben Okafor");
  const cal = await addAdult(db, familyId, "Cal Whitfield");
  const v60 = await addItem(db, ann, { title: "Hario V60 kit", priceCents: 34_00, priority: true });
  const socks = await addItem(db, ann, {
    title: "Merino socks",
    imageUrl: "https://cdn.example.test/socks.jpg",
  });
  const puzzle = await addItem(db, ann, { title: "Songbirds puzzle", priceCents: null });
  return { ann, ben, cal, v60, socks, puzzle };
}

/** Ann's own list, as /my-list renders it. */
async function ownerMarkup(ann: Awaited<ReturnType<typeof whitfields>>["ann"]) {
  const view = await getListView(db, ann, ann.id);
  if (view?.viewerIs !== "owner") throw new Error("expected the owner's view");
  return renderToStaticMarkup(<MyListEditor items={view.items} cloth={clothFor(ann.id)} />);
}

/** Ben's view of Ann's list, as /members/[id] renders it: the control that must change. */
async function giverMarkup(
  whit: Awaited<ReturnType<typeof whitfields>>,
  viewer: Awaited<ReturnType<typeof whitfields>>["ben"],
) {
  const list = (await getGiverList(db, viewer, whit.ann.id)) as GiverListView;
  const ownerCloth = clothFor(whit.ann.id);
  return renderToStaticMarkup(
    <Pile label="Ann's wishes" cloth={ownerCloth}>
      {list.items.map((item) => {
        const c = item.claim;
        const claim = !c
          ? ({ status: "open" } as const)
          : c.byMe
            ? claimedByMe(c).claim
            : claimedBy(c.claimerName, c).claim;
        return (
          <GiverBundle
            key={item.id}
            wish={{ ...item, store: undefined }}
            wrap={giverWrap(claim, list.wrapCloths[item.id] ?? ownerCloth)}
            ownerCloth={ownerCloth}
            ownerName="Ann Whitfield"
            actions={null}
          />
        );
      })}
    </Pile>,
  );
}

describe("the owner's list", () => {
  it("renders identical markup with no claims, claims, chip-ins and bought", async () => {
    const whit = await whitfields();
    const { ann, ben, cal, v60, socks } = whit;

    const unclaimed = await ownerMarkup(ann);
    const giverBefore = await giverMarkup(whit, cal);

    // Ben claims the socks.
    await claim(db, socks, ann, ben.id);
    const claimed = await ownerMarkup(ann);

    // Ben organizes the V60 as a group gift, Cal chips in, and it's bought.
    const [row] = await claim(db, v60, ann, ben.id);
    await contribute(db, row, cal.id);
    await db
      .update(claims)
      .set({ boughtAt: new Date(), chipInOpen: true })
      .where(eq(claims.id, row.id));
    const everything = await ownerMarkup(ann);
    const giverAfter = await giverMarkup(whit, cal);

    expect(claimed).toBe(unclaimed);
    expect(everything).toBe(unclaimed);

    // The control: the same claims do change what a giver sees, so the comparison above has teeth.
    expect(giverAfter).not.toBe(giverBefore);
    expect(giverAfter).toContain("You + 1 · bought");
    expect(giverAfter).toContain("Ben has it");

    // And what the owner's markup is: every wish open, in Ann's cloth, no chip, flap or cover.
    const doc = new DOMParser().parseFromString(everything, "text/html");
    const wishes = [...doc.querySelectorAll<HTMLElement>("[data-wish]")];
    expect(wishes).toHaveLength(3);
    for (const wish of wishes) {
      expect(wish.dataset.form).toBe("open");
      expect(wish.getAttribute("style")).toBeNull();
      expect(wish.querySelector(".wrap")!.getAttribute("data-cloth")).toBe(
        `${clothFor(ann.id).pattern}-${clothFor(ann.id).dye}`,
      );
    }
    expect(doc.querySelector(".flap, .cover, [data-chip], .state-chip")).toBeNull();
    expect(everything).not.toMatch(/claim|bought|chip.?in|group gift|contribut|organiz/i);
    expect(everything).not.toContain("Ben");
    expect(everything).not.toContain("Cal");
  });
});
