import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { families, items, kidManagers, lists, members, users, invites } from "@/db/schema";
import { getListView } from "@/lists/listView";
import { DEMO_ADULTS, DEMO_CLAIMS, DEMO_FAMILY_ID, DEMO_KIDS, DEMO_FAMILY_NAME } from "./data";
import { createFamilyWithOwner } from "@/family/store";
import { addKid } from "@/kids/store";
import { SeedConflictError, SeedRefusedError, runSeed, seedDemoFamily } from "./seed";

let db: PgliteDb;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(async () => {
  await db.$client.close();
});

/** Every row the seed writes, by identity, so "nothing changed" can't hide a delete-and-reinsert. */
async function snapshot() {
  const claimIds = await db.execute<{ id: string }>(sql`select id from claims order by id`);
  return {
    users: await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .orderBy(users.id),
    families: await db.select({ id: families.id }).from(families).orderBy(families.id),
    members: await db.select({ id: members.id }).from(members).orderBy(members.id),
    kidManagers: await db
      .select({ kid: kidManagers.kidMemberId, manager: kidManagers.managerMemberId })
      .from(kidManagers)
      .orderBy(kidManagers.kidMemberId),
    lists: await db.select({ id: lists.id }).from(lists).orderBy(lists.id),
    items: await db.select({ id: items.id, seq: items.seq }).from(items).orderBy(items.id),
    invites: await db
      .select({ id: invites.id, token: invites.token, revokedAt: invites.revokedAt })
      .from(invites)
      .orderBy(invites.id),
    claims: claimIds.rows.map((r) => r.id),
  };
}

describe("demo seed", () => {
  it("seed is idempotent", async () => {
    const first = await seedDemoFamily(db);
    expect(first.familyCreated).toBe(true);
    const afterFirst = await snapshot();

    // The family is what ./data.ts says: 6 adults, 3 kids, every wish and claim.
    const wishCount = [...DEMO_ADULTS, ...DEMO_KIDS].reduce((n, p) => n + p.wishes.length, 0);
    expect(afterFirst.families).toHaveLength(1);
    expect(afterFirst.users).toHaveLength(6);
    expect(afterFirst.members).toHaveLength(9);
    expect(afterFirst.kidManagers).toHaveLength(3);
    expect(afterFirst.lists).toHaveLength(9);
    expect(afterFirst.items).toHaveLength(wishCount);
    expect(afterFirst.invites).toHaveLength(1);
    expect(afterFirst.claims).toHaveLength(DEMO_CLAIMS.length);

    // Running it again, and again, changes nothing: same rows, same ids, same invite link.
    const second = await seedDemoFamily(db);
    await seedDemoFamily(db);
    expect(second.familyCreated).toBe(false);
    expect(await snapshot()).toEqual(afterFirst);
  });

  it("completes a partly seeded family without duplicating the rest", async () => {
    await seedDemoFamily(db);
    const whole = await snapshot();
    // Lose a wish and its claim, as if the first run had been interrupted before it.
    await db.delete(items).where(eq(items.title, "Pour-over coffee kit"));
    await seedDemoFamily(db);
    const repaired = await snapshot();
    expect(repaired.items).toHaveLength(whole.items.length);
    expect(repaired.claims).toHaveLength(whole.claims.length);
    expect(repaired.members).toEqual(whole.members);
    expect(repaired.invites).toEqual(whole.invites);
  });

  it("refuses to add the demo to a family it did not make, and writes nothing", async () => {
    // Opal's address already belongs to someone's own one-person family.
    const [opal] = await db
      .insert(users)
      .values({ name: "Opal", email: DEMO_ADULTS[0].email })
      .returning();
    await createFamilyWithOwner(db, opal, "Sandbox");
    const before = await snapshot();

    await expect(seedDemoFamily(db)).rejects.toThrow(SeedConflictError);
    await expect(seedDemoFamily(db)).rejects.toThrow(/"Sandbox"/);
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a user-made family named Marigold, and writes nothing", async () => {
    // Exactly what an interrupted first run would leave behind, except that a person made it: same
    // name, Opal its only member. Only the reserved id says which one the seed made.
    const [opal] = await db
      .insert(users)
      .values({ name: "Opal", email: DEMO_ADULTS[0].email })
      .returning();
    await createFamilyWithOwner(db, opal, DEMO_FAMILY_NAME);
    const before = await snapshot();

    await expect(seedDemoFamily(db)).rejects.toThrow(SeedConflictError);
    await expect(seedDemoFamily(db)).rejects.toThrow(/"Marigold"/);
    expect(await snapshot()).toEqual(before);
  });

  it("resumes a run that stopped right after creating the family", async () => {
    const [opal] = await db
      .insert(users)
      .values({ name: "Opal Marigold", email: DEMO_ADULTS[0].email })
      .returning();
    await createFamilyWithOwner(db, opal, DEMO_FAMILY_NAME, DEMO_FAMILY_ID);

    const resumed = await seedDemoFamily(db);
    expect(resumed).toMatchObject({ familyId: DEMO_FAMILY_ID, familyCreated: false });
    const after = await snapshot();
    expect(after.families).toEqual([{ id: DEMO_FAMILY_ID }]);
    expect(after.members).toHaveLength(9);
    expect(after.claims).toHaveLength(DEMO_CLAIMS.length);
  });

  it("refuses when any seed adult, not just the first, is in another family", async () => {
    const [basil] = await db
      .insert(users)
      .values({ name: "Basil", email: DEMO_ADULTS[1].email })
      .returning();
    await createFamilyWithOwner(db, basil, "Basil's own");
    const before = await snapshot();

    await expect(seedDemoFamily(db)).rejects.toThrow(SeedConflictError);
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a database with any user who isn't a seed adult, and writes nothing", async () => {
    // Not in any family, so no family check catches it: the seed is for demo-only databases.
    await db.insert(users).values({ name: "Ruth", email: "ruth@example.test" });
    const before = await snapshot();

    await expect(seedDemoFamily(db)).rejects.toThrow(SeedConflictError);
    await expect(seedDemoFamily(db)).rejects.toThrow(/ruth@example\.test/);
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a demo family that holds a kid the seed doesn't know, and writes nothing", async () => {
    // A kid has no user row, so only the member rows show it. Moss is not in DEMO_KIDS.
    const [opal] = await db
      .insert(users)
      .values({ name: "Opal Marigold", email: DEMO_ADULTS[0].email })
      .returning();
    const { family } = await createFamilyWithOwner(db, opal, DEMO_FAMILY_NAME, DEMO_FAMILY_ID);
    const [manager] = await db.select({ id: members.id }).from(members);
    await addKid(db, { id: manager.id, familyId: family.id, kind: "adult" }, "Moss");
    const before = await snapshot();

    await expect(seedDemoFamily(db)).rejects.toThrow(SeedConflictError);
    await expect(seedDemoFamily(db)).rejects.toThrow(/"Moss"/);
    expect(await snapshot()).toEqual(before);
  });

  it("refuses a second kid with a seed kid's name", async () => {
    await seedDemoFamily(db);
    const [opal] = await db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.displayName, "Opal Marigold"));
    await addKid(db, { id: opal.id, familyId: DEMO_FAMILY_ID, kind: "adult" }, "Pip");
    const before = await snapshot();

    await expect(seedDemoFamily(db)).rejects.toThrow(SeedConflictError);
    expect(await snapshot()).toEqual(before);
  });

  it("reserves a family id the app's generator can never produce", async () => {
    // RFC 9562: the version is the 13th hex digit. gen_random_uuid() only makes version 4.
    const version = (id: string) => id.replaceAll("-", "")[12];
    expect(version(DEMO_FAMILY_ID)).toBe("5");
    const { rows } = await db.execute<{ id: string }>(
      sql`select gen_random_uuid()::text as id from generate_series(1, 50)`,
    );
    for (const { id } of rows) expect(version(id)).toBe("4");
  });

  it("keeps the name of a user who signed in before the seed ran", async () => {
    // The test sign-in form names a user after their email when no name is typed.
    await db.insert(users).values({ name: "opal.marigold", email: DEMO_ADULTS[0].email });
    await seedDemoFamily(db);
    const [opal] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.email, DEMO_ADULTS[0].email));
    expect(opal.name).toBe("opal.marigold");
  });

  it("all seed emails end with @example.com", async () => {
    const declared = DEMO_ADULTS.map((a) => a.email);
    expect(declared).toHaveLength(6);
    for (const email of declared) expect(email).toMatch(/^[a-z.]+@example\.com$/);

    await seedDemoFamily(db);
    const stored = await db.select({ email: users.email }).from(users);
    expect(stored).toHaveLength(6);
    for (const { email } of stored) expect(email?.endsWith("@example.com")).toBe(true);
  });

  it("uses only example.com product links", async () => {
    await seedDemoFamily(db);
    const rows = await db.select({ url: items.url, title: items.title }).from(items);
    expect(rows.length).toBeGreaterThan(0);
    for (const { url } of rows) expect(url).toMatch(/^https:\/\/example\.com\//);
  });

  it("gives every kid a manager and the family its name", async () => {
    await seedDemoFamily(db);
    const [family] = await db.select({ name: families.name }).from(families);
    expect(family.name).toBe(DEMO_FAMILY_NAME);
    const kids = await db.select({ id: members.id }).from(members).where(eq(members.kind, "kid"));
    const managed = new Set((await snapshot()).kidManagers.map((k) => k.kid));
    expect(kids).toHaveLength(3);
    for (const kid of kids) expect(managed.has(kid.id)).toBe(true);
  });

  it("keeps the seeded claims out of the list owner's view", async () => {
    const { familyId } = await seedDemoFamily(db);
    const everyone = await db
      .select({ id: members.id, name: members.displayName })
      .from(members)
      .where(eq(members.familyId, familyId));
    const opal = everyone.find((m) => m.name === "Opal Marigold")!;
    const basil = everyone.find((m) => m.name === "Basil Marigold")!;

    // Basil and Hazel each claimed one of Opal's wishes. Opal's own view has no trace of either ...
    const own = await getListView(db, { id: opal.id, familyId }, opal.id);
    expect(own?.viewerIs).toBe("owner");
    expect(JSON.stringify(own)).not.toMatch(/claim|Basil/i);
    // ... while Basil, and everyone else, see both claims.
    const seenByBasil = await getListView(db, { id: basil.id, familyId }, opal.id);
    expect(seenByBasil?.viewerIs).toBe("family");
    if (seenByBasil?.viewerIs !== "family") throw new Error("unreachable");
    expect(seenByBasil.items.filter((i) => i.claim)).toHaveLength(2);
  });

  it("seed refuses in production without SEED_DEMO=1", async () => {
    await expect(runSeed({ NODE_ENV: "production" }, db)).rejects.toThrow(SeedRefusedError);
    // Only the exact value 1 counts as intent.
    await expect(runSeed({ NODE_ENV: "production", SEED_DEMO: "true" }, db)).rejects.toThrow(
      SeedRefusedError,
    );
    await expect(runSeed({ NODE_ENV: "production", SEED_DEMO: "" }, db)).rejects.toThrow(
      SeedRefusedError,
    );
    expect(await db.select({ id: users.id }).from(users)).toEqual([]);

    // Explicit opt-in works; so does any non-production environment.
    await expect(runSeed({ NODE_ENV: "production", SEED_DEMO: "1" }, db)).resolves.toMatchObject({
      familyCreated: true,
    });
    await expect(runSeed({ NODE_ENV: "development" }, db)).resolves.toMatchObject({
      familyCreated: false,
    });
    await expect(runSeed({}, db)).resolves.toMatchObject({ familyCreated: false });
  });
});
