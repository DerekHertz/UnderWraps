import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER } from "./client";
import { newInviteToken } from "./ids";
import { createTestDb, type PgliteDb } from "./pglite";
import { claims, families, invites, items, kidManagers, lists, members, users } from "./schema";
import { addAdult, addItem, addKid, claim, createFamily, pgError, PG } from "./test-fixtures";

// One migrated database for the file; every test builds its own family, so
// tests don't share rows.
let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
});
afterAll(async () => {
  await db.$client.close();
});

async function count(table: typeof claims | typeof items | typeof lists | typeof members) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return row.n;
}

describe("schema", () => {
  // A fresh PGlite boots and runs every migration: seconds on a busy machine, as in
  // pglite-shared.test.ts.
  it("migrations apply cleanly to an empty database", { timeout: 30_000 }, async () => {
    const fresh = await createTestDb();
    try {
      const tables = await fresh.execute<{ table_name: string }>(sql`
        select table_name from information_schema.tables
        where table_schema = 'public' order by table_name`);
      expect(tables.rows.map((r) => r.table_name)).toEqual([
        "accounts",
        "claim_contributors",
        "claims",
        "families",
        "invites",
        "items",
        "kid_managers",
        "link_import_counters",
        "link_preview_counters",
        "lists",
        "members",
        "sessions",
        "users",
        "wish_drafts",
      ]);
      const triggers = await fresh.execute<{ tgname: string }>(sql`
        select tgname from pg_trigger where not tgisinternal order by tgname`);
      expect(triggers.rows.map((r) => r.tgname)).toEqual([
        "kid_managers_kid_has_manager",
        "members_kid_has_manager",
      ]);
      // Re-running is a no-op (journal is respected).
      await migrate(fresh, { migrationsFolder: MIGRATIONS_FOLDER });
    } finally {
      await fresh.$client.close();
    }
  });

  it("a member cannot have both userId and managerId", async () => {
    // In this model "managed" means a kid with kid_managers rows, and the kind
    // decides which side a member is on, so the XOR holds in every direction.
    const familyId = await createFamily(db);
    const parent = await addAdult(db, familyId, "Pat Parent");
    const other = await addAdult(db, familyId, "Olive Other");
    const [someUser] = await db
      .insert(users)
      .values({ email: "kid-login@example.test" })
      .returning();

    // A kid with a login.
    expect(
      await pgError(
        db.insert(members).values({ familyId, kind: "kid", userId: someUser.id, displayName: "K" }),
      ),
    ).toEqual({ code: PG.checkViolation, constraint: "members_kind_matches_user" });

    // An adult without one.
    expect(
      await pgError(db.insert(members).values({ familyId, kind: "adult", displayName: "A" })),
    ).toEqual({ code: PG.checkViolation, constraint: "members_kind_matches_user" });

    // A signed-in adult given a manager.
    expect(
      await pgError(
        db
          .insert(kidManagers)
          .values({ familyId, kidMemberId: other.id, managerMemberId: parent.id }),
      ),
    ).toEqual({ code: PG.foreignKeyViolation, constraint: "kid_managers_kid_fk" });
  });

  it("a member has at most one list", async () => {
    const familyId = await createFamily(db);
    const adult = await addAdult(db, familyId);
    expect(await pgError(db.insert(lists).values({ memberId: adult.id, familyId }))).toEqual({
      code: PG.uniqueViolation,
      constraint: "lists_member_unique",
    });
  });

  it("an item can only be claimed once", async () => {
    const familyId = await createFamily(db);
    const owner = await addAdult(db, familyId, "Owen Owner");
    const first = await addAdult(db, familyId, "Fay First");
    const second = await addAdult(db, familyId, "Sam Second");
    const itemId = await addItem(db, owner);

    await claim(db, itemId, owner, first.id);
    expect(await pgError(claim(db, itemId, owner, second.id))).toEqual({
      code: PG.uniqueViolation,
      constraint: "claims_item_unique",
    });
    // The same claimer twice is also a duplicate.
    expect(await pgError(claim(db, itemId, owner, first.id))).toEqual({
      code: PG.uniqueViolation,
      constraint: "claims_item_unique",
    });
  });

  it("deleting an item cascades its claim", async () => {
    const familyId = await createFamily(db);
    const owner = await addAdult(db, familyId);
    const claimer = await addAdult(db, familyId);
    const itemId = await addItem(db, owner);
    const [c] = await claim(db, itemId, owner, claimer.id);

    await db.delete(items).where(eq(items.id, itemId));
    expect(await db.select().from(claims).where(eq(claims.id, c.id))).toEqual([]);
  });

  it("invite tokens are unique", async () => {
    const familyA = await createFamily(db);
    const familyB = await createFamily(db);
    const a = await addAdult(db, familyA);
    const b = await addAdult(db, familyB);
    const [invite] = await db
      .insert(invites)
      .values({ familyId: familyA, createdByMemberId: a.id })
      .returning();
    expect(invite.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(
      await pgError(
        db
          .insert(invites)
          .values({ familyId: familyB, createdByMemberId: b.id, token: invite.token }),
      ),
    ).toEqual({ code: PG.uniqueViolation, constraint: "invites_token_unique" });
  });
});

describe("claims", () => {
  it("a member cannot claim an item on their own list", async () => {
    const familyId = await createFamily(db);
    const owner = await addAdult(db, familyId);
    const itemId = await addItem(db, owner);
    expect(await pgError(claim(db, itemId, owner, owner.id))).toEqual({
      code: PG.checkViolation,
      constraint: "claims_not_own_item",
    });
  });

  it("a claim must name the item's real owner (no lying past claims_not_own_item)", async () => {
    const familyId = await createFamily(db);
    const owner = await addAdult(db, familyId);
    const decoy = await addAdult(db, familyId);
    const itemId = await addItem(db, owner);
    // owner claims own item while claiming the decoy owns it.
    expect(await pgError(claim(db, itemId, decoy, owner.id))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "claims_item_fk",
    });
  });

  it("a parent can claim an item on their kid's list", async () => {
    const familyId = await createFamily(db);
    const parent = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [parent.id]);
    const itemId = await addItem(db, kid);
    const [c] = await claim(db, itemId, kid, parent.id);
    expect(c.claimerKind).toBe("adult");
  });

  it("a kid cannot claim", async () => {
    const familyId = await createFamily(db);
    const parent = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [parent.id]);
    const itemId = await addItem(db, parent);
    expect(await pgError(claim(db, itemId, parent, kid.id))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "claims_claimer_fk",
    });
  });

  it("a member of another family cannot claim", async () => {
    const owner = await addAdult(db, await createFamily(db));
    const outsider = await addAdult(db, await createFamily(db));
    const itemId = await addItem(db, owner);
    expect(await pgError(claim(db, itemId, owner, outsider.id))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "claims_claimer_fk",
    });
  });
});

describe("kid-parent link", () => {
  it("a kid can have more than one manager", async () => {
    const familyId = await createFamily(db);
    const mom = await addAdult(db, familyId);
    const dad = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [mom.id, dad.id]);
    const links = await db.select().from(kidManagers).where(eq(kidManagers.kidMemberId, kid.id));
    expect(links.map((l) => l.managerMemberId).sort()).toEqual([mom.id, dad.id].sort());
  });

  it("a kid must have at least one manager", async () => {
    const familyId = await createFamily(db);
    expect(await pgError(addKid(db, familyId, []))).toEqual({
      code: PG.checkViolation,
      constraint: "kid_has_manager",
    });
  });

  it("a kid's manager must be an adult in the same family", async () => {
    const familyId = await createFamily(db);
    const parent = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [parent.id]);
    const stranger = await addAdult(db, await createFamily(db));

    expect(await pgError(addKid(db, familyId, [stranger.id]))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "kid_managers_manager_fk",
    });
    expect(await pgError(addKid(db, familyId, [kid.id]))).toEqual({
      code: PG.foreignKeyViolation,
      constraint: "kid_managers_manager_fk",
    });
  });

  it("removing a kid's last manager is rejected; a co-manager makes it allowed", async () => {
    const familyId = await createFamily(db);
    const mom = await addAdult(db, familyId);
    const dad = await addAdult(db, familyId);
    await addKid(db, familyId, [mom.id]);

    expect(await pgError(db.delete(members).where(eq(members.id, mom.id)))).toEqual({
      code: PG.checkViolation,
      constraint: "kid_has_manager",
    });

    const kid2 = await addKid(db, familyId, [mom.id, dad.id]);
    await db.delete(kidManagers).where(eq(kidManagers.managerMemberId, dad.id));
    const left = await db.select().from(kidManagers).where(eq(kidManagers.kidMemberId, kid2.id));
    expect(left.map((l) => l.managerMemberId)).toEqual([mom.id]);
  });
});

describe("cascades and checks", () => {
  it("deleting a member deletes their list, items, and claims on them", async () => {
    const familyId = await createFamily(db);
    const parent = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [parent.id]);
    const aunt = await addAdult(db, familyId);
    const itemId = await addItem(db, kid);
    await claim(db, itemId, kid, aunt.id);

    await db.delete(members).where(eq(members.id, kid.id));
    expect(await db.select().from(lists).where(eq(lists.id, kid.listId))).toEqual([]);
    expect(await db.select().from(items).where(eq(items.id, itemId))).toEqual([]);
    expect(await db.select().from(claims).where(eq(claims.itemId, itemId))).toEqual([]);
  });

  it("deleting a family deletes everything in it", async () => {
    const before = await Promise.all([count(members), count(lists), count(items), count(claims)]);
    const familyId = await createFamily(db);
    const parent = await addAdult(db, familyId);
    const kid = await addKid(db, familyId, [parent.id]);
    await claim(db, await addItem(db, kid), kid, parent.id);

    await db.delete(families).where(eq(families.id, familyId));
    const after = await Promise.all([count(members), count(lists), count(items), count(claims)]);
    expect(after).toEqual(before);
  });

  it("items need an http(s) url and a non-negative price", async () => {
    const owner = await addAdult(db, await createFamily(db));
    expect(await pgError(addItem(db, owner, { url: "javascript:alert(1)" }))).toEqual({
      code: PG.checkViolation,
      constraint: "items_url_http",
    });
    // A wish may have no link at all (#90), but a link it has is http(s).
    await addItem(db, owner, { title: "Socks", url: null });
    expect(await pgError(addItem(db, owner, { url: "" }))).toEqual({
      code: PG.checkViolation,
      constraint: "items_url_http",
    });
    expect(await pgError(addItem(db, owner, { priceCents: -1 }))).toEqual({
      code: PG.checkViolation,
      constraint: "items_price_nonnegative",
    });
    await addItem(db, owner, { priceCents: null, note: null });
  });

  it("a family has at most one active invite; revoking frees the slot", async () => {
    const familyId = await createFamily(db);
    const adult = await addAdult(db, familyId);
    const [first] = await db
      .insert(invites)
      .values({ familyId, createdByMemberId: adult.id })
      .returning();
    expect(
      await pgError(db.insert(invites).values({ familyId, createdByMemberId: adult.id })),
    ).toEqual({ code: PG.uniqueViolation, constraint: "invites_one_active_per_family" });

    await db.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, first.id));
    await db.insert(invites).values({ familyId, createdByMemberId: adult.id });
  });

  it("invite tokens must be 256-bit base64url", async () => {
    const familyId = await createFamily(db);
    const adult = await addAdult(db, familyId);
    expect(newInviteToken()).not.toEqual(newInviteToken());
    expect(
      await pgError(
        db.insert(invites).values({
          familyId,
          createdByMemberId: adult.id,
          token: "short" as ReturnType<typeof newInviteToken>,
        }),
      ),
    ).toEqual({ code: PG.checkViolation, constraint: "invites_token_format" });
  });
});
