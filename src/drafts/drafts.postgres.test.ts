// PGlite has one connection, so racing imports needs a real Postgres (TEST_POSTGRES_URL).
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AdultMember } from "@/auth/current";
import { linkImportCounters, members, wishDrafts } from "@/db/schema";
import { addAdult, createFamily } from "@/db/test-fixtures";
import { createTestDatabase, type TestDatabase } from "@/db/test-postgres";
import type { EditableList } from "@/items/can-edit-list";
import { extractLinks } from "@/links/extract";
import { DRAFTS_MAX } from "./limits";
import { queueImport } from "./store";

const serverUrl = process.env.TEST_POSTGRES_URL;
if (!serverUrl && process.env.GITHUB_ACTIONS) {
  throw new Error("TEST_POSTGRES_URL must be set in CI so these tests don't silently skip");
}

describe.skipIf(!serverUrl)("queueImport on a real Postgres server", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl!, { poolMax: 10 });
  });

  afterAll(async () => {
    await testDb?.drop();
  });

  async function newList(): Promise<{
    editor: AdultMember;
    list: EditableList;
    userId: string;
  }> {
    const db = testDb.db;
    const adult = await addAdult(db, await createFamily(db));
    const [row] = await db
      .select({ userId: members.userId })
      .from(members)
      .where(eq(members.id, adult.id));
    const list: EditableList = {
      id: adult.listId,
      memberId: adult.id,
      ownerKind: "adult",
      familyId: adult.familyId,
    };
    const editor: AdultMember = { id: adult.id, familyId: adult.familyId, kind: "adult" };
    return { editor, list, userId: row.userId! };
  }

  const batch = (name: string, n = 25) =>
    extractLinks(
      Array.from({ length: n }, (_, i) => `https://shop.example/${name}/${i}`).join(" "),
    );

  const drafts = (list: EditableList) =>
    testDb.db.select().from(wishDrafts).where(eq(wishDrafts.listId, list.id));
  const charged = async (userId: string) =>
    (
      await testDb.db.select().from(linkImportCounters).where(eq(linkImportCounters.userId, userId))
    )[0]?.hits ?? 0;

  it(`never lets concurrent imports overfill a list past ${DRAFTS_MAX}, nor charge a refused one`, async () => {
    const { editor, list, userId } = await newList();
    const results = await Promise.all(
      ["a", "b", "c", "d"].map((name) => queueImport(testDb.db, editor, list, userId, batch(name))),
    );
    expect(results.filter((r) => r?.status === "imported")).toHaveLength(2);
    expect(results.filter((r) => r?.status === "full")).toHaveLength(2);
    expect(await drafts(list)).toHaveLength(DRAFTS_MAX);
    expect(await charged(userId)).toBe(DRAFTS_MAX);
  });

  it("queues each link once when the same links are imported at the same time", async () => {
    const { editor, list, userId } = await newList();
    const same = batch("same", 10);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => queueImport(testDb.db, editor, list, userId, same)),
    );
    expect(results.map((r) => (r?.status === "imported" ? r.added : -1)).sort()).toEqual([
      0, 0, 0, 0, 10,
    ]);
    expect(await drafts(list)).toHaveLength(10);
    expect(await charged(userId)).toBe(10);
  });

  it("charges a user's imports across their lists together, all or nothing", async () => {
    const one = await newList();
    const lists = [one, ...(await Promise.all([1, 2, 3, 4].map(() => newList())))];
    const results = await Promise.all(
      lists.map(({ editor, list }, i) =>
        queueImport(testDb.db, editor, list, one.userId, batch(`u${i}`)),
      ),
    );
    expect(results.filter((r) => r?.status === "imported")).toHaveLength(4);
    expect(results.filter((r) => r?.status === "limited")).toEqual([
      { status: "limited", left: 0, retryInMinutes: 60 },
    ]);
    expect(await charged(one.userId)).toBe(100);
  });
});
