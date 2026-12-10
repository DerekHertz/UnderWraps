import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { DEMO_ADULTS } from "@/seed/data";
import { accounts, families, items, kidManagers, members, sessions, users } from "@/db/schema";
import { FAMILY_CAP } from "./cap";
import { familyOfUser } from "./store";
import { seedFamily, seedFamilyInput } from "./testSeedFamily";

let db: PgliteDb;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(async () => {
  await db.$client.close();
});

const wish = { title: "Hario V60", url: "https://coffee.example/v60", priceCents: 34_00 };

describe("seedFamilyInput", () => {
  it("refuses any address the test sign-in refuses", () => {
    for (const email of ["someone@example.org", "Ann@example.test", " ann@example.test", ""]) {
      const parsed = seedFamilyInput.safeParse({
        family: "Whitfield",
        adults: [{ email, name: "Ann" }],
      });
      expect(parsed.success, email).toBe(false);
    }
  });

  it("refuses the demo seed's @example.com adults, which the test sign-in takes", () => {
    expect(DEMO_ADULTS.length).toBeGreaterThan(0);
    for (const { email } of DEMO_ADULTS) {
      const parsed = seedFamilyInput.safeParse({
        family: "Review",
        adults: [{ email, name: "Opal" }],
      });
      expect(parsed.success, email).toBe(false);
    }
  });

  it("needs a family name and at least one adult", () => {
    const ann = { email: "ann@example.test", name: "Ann" };
    expect(seedFamilyInput.safeParse({ family: " ", adults: [ann] }).success).toBe(false);
    expect(seedFamilyInput.safeParse({ family: "Whitfield", adults: [] }).success).toBe(false);
  });
});

describe("seedFamily", () => {
  it("creates the family, joins the others, seeds lists and kids, and opens a session each", async () => {
    const seeded = await seedFamily(
      db,
      seedFamilyInput.parse({
        family: "Whitfield",
        adults: [
          { email: "ann@example.test", name: "Ann", kids: [{ name: "Maya", items: [wish] }] },
          { email: "ben@example.test", name: "Ben", items: [wish, { ...wish, title: "Socks" }] },
        ],
      }),
    );
    expect(seeded.adults).toHaveLength(2);
    for (const email of ["ann@example.test", "ben@example.test"]) {
      const [user] = await db.select().from(users).where(eq(users.email, email));
      expect((await familyOfUser(db, user.id))?.id).toBe(seeded.familyId);
    }
    const [ann, ben] = seeded.adults;
    expect(ann.kidIds).toHaveLength(1);
    const [manager] = await db
      .select()
      .from(kidManagers)
      .where(eq(kidManagers.kidMemberId, ann.kidIds[0]));
    expect(manager.managerMemberId).toBe(ann.memberId);
    expect(await db.select().from(items).where(eq(items.ownerMemberId, ben.memberId))).toHaveLength(
      2,
    );
    const familyMembers = await db
      .select()
      .from(members)
      .where(eq(members.familyId, seeded.familyId));
    expect(familyMembers.map((m) => m.kind).sort()).toEqual(["adult", "adult", "kid"]);
    for (const adult of seeded.adults) {
      const [session] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.sessionToken, adult.sessionToken));
      expect(session.expires.getTime()).toBeGreaterThan(Date.now());
    }
  });

  it("seeds past FAMILY_CAP: the e2e servers share one database across every spec", async () => {
    await db
      .insert(families)
      .values(Array.from({ length: FAMILY_CAP }, (_, i) => ({ name: `Family ${i}` })));
    const seeded = await seedFamily(
      db,
      seedFamilyInput.parse({
        family: "Late",
        adults: [{ email: "late@example.test", name: "L" }],
      }),
    );
    expect((await db.select().from(families)).length).toBe(FAMILY_CAP + 1);
    expect(seeded.adults).toHaveLength(1);
  });

  it("never takes over an address that is already in use", async () => {
    const [user] = await db
      .insert(users)
      .values({ email: "ann@example.test", name: "Ann" })
      .returning();
    await db
      .insert(accounts)
      .values({ userId: user.id, type: "oidc", provider: "google", providerAccountId: "1" });
    await expect(
      seedFamily(
        db,
        seedFamilyInput.parse({
          family: "Whitfield",
          adults: [{ email: "ann@example.test", name: "Ann" }],
        }),
      ),
    ).rejects.toThrow();
    expect(await db.select().from(sessions)).toEqual([]);
  });
});
