// Who can see a group gift's contributor names (#52), when the group changes while a page is being
// read. A read that decides the viewer may see a group in one query and loads its names in another
// can pair a membership that has ended with names added since. Each test holds the read right
// after its claims query, changes the group on another connection, then lets the read finish.
// Set TEST_POSTGRES_URL to a role that may CREATE DATABASE (CI runs a postgres service; see README).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import type { Db } from "@/db";
import { addAdult, addItem, createFamily, type TestMember } from "@/db/test-fixtures";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import { getListView } from "@/lists/listView";
import { getShoppingList } from "./shopping";
import { chipIn, claimItem, leaveChipIn, setChipIn } from "./fresh-page";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

describe.skipIf(!serverUrl)("contributor names under a changing group", () => {
  let testDb: TestDatabase;
  let db: Db;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!);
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

  /** Ann's wish, organized by Ben and open to chip-in, with Cal in. Dee isn't in yet. */
  async function groupWithCal() {
    const familyId = await createFamily(db, "Whitfield");
    const [ann, ben, cal, dee] = await Promise.all(
      ["Ann Whitfield", "Ben Okafor", "Cal Whitfield", "Dee Whitfield"].map((name) =>
        addAdult(db, familyId, name),
      ),
    );
    const item = await addItem(db, ann);
    expect(await claimItem(db, adult(ben), item)).toEqual({ ok: true });
    expect(await setChipIn(db, adult(ben), item, true)).toEqual({ ok: true });
    expect(await chipIn(db, adult(cal), item)).toEqual({ ok: true });
    return { ann, ben, cal, dee, item };
  }

  const CLAIMS_READ = /from "claims"/i;

  it("a former contributor's shopping list never names someone who joined after they left", async () => {
    const { cal, dee, item } = await groupWithCal();
    const hold = await testDb.paused(CLAIMS_READ);

    const reading = getShoppingList(hold.db, { id: cal.id, familyId: cal.familyId });
    await hold.reached;
    expect(await leaveChipIn(db, adult(cal), item)).toEqual({ ok: true });
    expect(await chipIn(db, adult(dee), item)).toEqual({ ok: true });
    hold.release();

    const list = await reading;
    expect(JSON.stringify(list)).not.toContain("Dee Whitfield");
    // What it shows is the group as it stood when Cal was in: just Ben's.
    expect(list.people.flatMap((p) => p.entries.map((e) => e.group?.others))).toEqual([[]]);
  });

  it("a former contributor's view of the list never names someone who joined after they left", async () => {
    const { ann, cal, dee, item } = await groupWithCal();
    const hold = await testDb.paused(CLAIMS_READ);

    const reading = getListView(hold.db, { id: cal.id, familyId: cal.familyId }, ann.id);
    await hold.reached;
    expect(await leaveChipIn(db, adult(cal), item)).toEqual({ ok: true });
    expect(await chipIn(db, adult(dee), item)).toEqual({ ok: true });
    hold.release();

    const view = await reading;
    expect(JSON.stringify(view)).not.toContain("Dee Whitfield");
  });
});
