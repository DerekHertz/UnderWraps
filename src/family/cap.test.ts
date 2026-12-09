import { randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { families, members, users, waitlistEntries } from "@/db/schema";
import { FAMILY_CAP } from "./cap";
import { familyCap } from "./capSetting";
import {
  activeInviteToken,
  createFamilyWithOwner,
  joinByInvite,
  leaveFamily,
  membershipOfUser,
  waitlistStatus,
  type FamilyUser,
} from "./store";
import { admitted } from "./test-create";
import { approveWaitlisted, listWaitlist } from "./waitlist";

// The family cap (DER-89) on PGlite: who is admitted, who waits, and what a waitlisting writes.
// The concurrent half lives in cap.postgres.test.ts, on a real server.

const CAP = 2;

let db: PgliteDb;
beforeAll(async () => {
  db = await createTestDb();
}, 30_000);
afterAll(async () => {
  await db.$client.close();
});
beforeEach(async () => {
  await db.delete(families);
  await db.delete(users);
});

async function person(name: string): Promise<FamilyUser> {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${name.toLowerCase()}-${randomUUID()}@example.test` })
    .returning();
  return user;
}

const create = (user: FamilyUser, name = `${user.name}s`) =>
  createFamilyWithOwner(db as unknown as Db, user, name, { cap: CAP });

/** Creates families until `CAP` exist. */
async function fillCap() {
  for (let i = await tableCount(families); i < CAP; i++) {
    await admitted(create(await person(`Filler${i}`)));
  }
}

async function tableCount(table: typeof families | typeof members | typeof waitlistEntries) {
  const [{ n }] = await db.select({ n: count() }).from(table);
  return n;
}

describe("the cap", () => {
  it("admits creates until `cap` families exist, then waitlists the next, writing nothing else", async () => {
    await fillCap();
    const late = await person("Late");
    const membersBefore = await tableCount(members);

    expect(await create(late)).toEqual({ status: "waitlisted" });
    expect(await tableCount(families)).toBe(CAP);
    expect(await tableCount(members)).toBe(membersBefore);
    expect(await waitlistStatus(db as unknown as Db, late.id)).toBe("waiting");
  });

  it("keeps one waitlist entry per user, whatever the retries", async () => {
    await fillCap();
    const late = await person("Late");
    for (let i = 0; i < 3; i++) expect(await create(late)).toEqual({ status: "waitlisted" });
    const [entry] = await db.select().from(waitlistEntries);
    expect(await tableCount(waitlistEntries)).toBe(1);

    expect(await create(late)).toEqual({ status: "waitlisted" });
    const [again] = await db.select().from(waitlistEntries);
    expect(again).toEqual(entry);
  });

  it("lets an approved user create a family over a full cap, once", async () => {
    await fillCap();
    const late = await person("Late");
    await create(late);
    expect(await approveWaitlisted(db as unknown as Db, late.email!)).toBe("approved");
    expect(await waitlistStatus(db as unknown as Db, late.id)).toBe("approved");

    const result = await create(late);
    expect(result).toMatchObject({ status: "admitted", created: true });
    expect(await tableCount(families)).toBe(CAP + 1);
    expect(await create(late, "Second")).toMatchObject({ status: "admitted", created: false });
    expect(await tableCount(families)).toBe(CAP + 1);
  });

  it("gives a user who has a family that family back, even with the cap full", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(create(ann));
    await fillCap();
    expect(await tableCount(families)).toBe(CAP);

    expect(await create(ann, "Another")).toEqual({ status: "admitted", family, created: false });
    expect(await tableCount(waitlistEntries)).toBe(0);
  });

  it("never caps joining by invite", async () => {
    const ann = await person("Ann");
    const { family } = await admitted(create(ann));
    await fillCap();
    const ben = await person("Ben");
    expect(await create(ben)).toEqual({ status: "waitlisted" });

    const token = (await activeInviteToken(db as unknown as Db, family.id))!;
    expect(await joinByInvite(db as unknown as Db, ben, token)).toEqual({
      status: "member",
      family,
    });
    expect(await tableCount(families)).toBe(CAP);
  });

  it("frees a place when a family is deleted", async () => {
    await fillCap();
    const late = await person("Late");
    expect(await create(late)).toEqual({ status: "waitlisted" });

    const [first] = await db.select().from(users).where(eq(users.name, "Filler0"));
    const membership = (await membershipOfUser(db as unknown as Db, first.id))!;
    expect(
      await leaveFamily(
        db as unknown as Db,
        first.id,
        membership.member.id,
        membership.family.name,
      ),
    ).toEqual({ status: "family_deleted" });

    expect(await create(late)).toMatchObject({ status: "admitted", created: true });
    expect(await tableCount(families)).toBe(CAP);
  });

  it("defaults to FAMILY_CAP, 35", async () => {
    expect(FAMILY_CAP).toBe(35);
    for (let i = 0; i < FAMILY_CAP; i++) {
      await db.insert(families).values({ name: `Family ${i}` });
    }
    const late = await person("Late");
    expect(await createFamilyWithOwner(db as unknown as Db, late, "Late")).toEqual({
      status: "waitlisted",
    });
    await db.delete(families).where(eq(families.name, "Family 0"));
    expect(await createFamilyWithOwner(db as unknown as Db, late, "Late")).toMatchObject({
      status: "admitted",
      created: true,
    });
  });
});

describe("approving", () => {
  it("approves only an existing entry, matching the email ignoring case", async () => {
    await fillCap();
    const late = await person("Late");
    const never = await person("Never");
    await create(late);

    const approve = (email: string) => approveWaitlisted(db as unknown as Db, email);
    expect(await approve("nobody@example.test")).toBe("no-user");
    expect(await approve(never.email!)).toBe("not-waitlisted");
    expect(await tableCount(waitlistEntries)).toBe(1);
    expect(await approve(late.email!.toUpperCase())).toBe("approved");
    expect(await approve(late.email!)).toBe("already-approved");
  });

  it("refuses an email two users share when case is ignored", async () => {
    const lower = await person("Twin");
    await db.insert(users).values({ name: "Twin2", email: lower.email!.toUpperCase() });
    await fillCap();
    await create(lower);
    expect(await approveWaitlisted(db as unknown as Db, lower.email!)).toBe("ambiguous");
    expect(await waitlistStatus(db as unknown as Db, lower.id)).toBe("waiting");
  });

  it("lists entries oldest first, with who is approved and who is in a family", async () => {
    await fillCap();
    const [ann, ben] = [await person("Ann"), await person("Ben")];
    await create(ann);
    await create(ben);
    await approveWaitlisted(db as unknown as Db, ann.email!);
    await create(ann);

    const rows = await listWaitlist(db as unknown as Db);
    expect(rows.map((r) => [r.email, r.approvedAt !== null, r.inFamily])).toEqual([
      [ann.email, true, true],
      [ben.email, false, false],
    ]);
  });

  it("goes with its user", async () => {
    await fillCap();
    const late = await person("Late");
    await create(late);
    await db.delete(users).where(eq(users.id, late.id));
    expect(await tableCount(waitlistEntries)).toBe(0);
  });
});

describe("familyCap", () => {
  const testMode = { AUTH_TEST_MODE: "1", NODE_ENV: "development" };

  it("is FAMILY_CAP in a production build or server, whatever E2E_FAMILY_CAP says", () => {
    for (const env of [
      { ...testMode, GIFT_PRODUCTION_BUILD: "1", E2E_FAMILY_CAP: "1000" },
      { ...testMode, NODE_ENV: "production", E2E_FAMILY_CAP: "1000" },
      { NODE_ENV: "development", E2E_FAMILY_CAP: "1000" },
    ]) {
      expect(familyCap(env), JSON.stringify(env)).toBe(FAMILY_CAP);
    }
  });

  it("takes E2E_FAMILY_CAP under the test-only sign-in, when it is a whole number", () => {
    expect(familyCap({ ...testMode, E2E_FAMILY_CAP: "2" })).toBe(2);
    expect(familyCap({ ...testMode, E2E_FAMILY_CAP: "0" })).toBe(0);
    for (const bad of [undefined, "", "-1", "2.5", "1e3", " 2", "ten"]) {
      expect(familyCap({ ...testMode, E2E_FAMILY_CAP: bad }), String(bad)).toBe(FAMILY_CAP);
    }
  });
});
