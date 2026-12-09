import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { createTestSession, isE2eEmail } from "@/auth/test-mode";
import type { Db } from "@/db";
import type { FamilyId, MemberId } from "@/db/ids";
import { members, users } from "@/db/schema";
import { seedInput, seedList } from "@/lists/testSeed";
import { familyNameInput } from "./input";
import { activeInviteToken, createFamilyWithOwner, joinByInvite } from "./store";

// Test mode only (e2e, #73): a family with signed-in adults, their wishes and their kids in one
// request, through the same store functions as the Create family and Join forms. Specs that aren't
// about signing in or joining use it instead of a dozen page renders each. Served only when
// isSeedEnabled (src/app/test/seed-family/route.ts).

/** Long enough for any e2e run. */
const SESSION_SECONDS = 24 * 60 * 60;

const adultInput = seedInput.extend({
  // E2e users only: narrower than the test sign-in, which also takes the demo seed's @example.com
  // adults. A seed that ran first would otherwise take one of those addresses before `pnpm db:seed`.
  email: z.string().refine(isE2eEmail, "Fake users only: an @example.test address."),
  name: z.string().trim().min(1).max(80),
});

export const seedFamilyInput = z.object({
  family: familyNameInput,
  /** The first creates the family; the others join it through its invite link, in order. */
  adults: z.array(adultInput).min(1).max(8),
});

export type SeedFamilyInput = z.input<typeof seedFamilyInput>;

export type SeededAdult = { memberId: MemberId; kidIds: MemberId[]; sessionToken: string };

/**
 * Creates each adult as a new user (an address already in use is refused, never reused), the family
 * with the first as its creator, the others' memberships through its invite, then each one's
 * wishes and kids, and a session per adult.
 */
export async function seedFamily(
  db: Db,
  input: z.output<typeof seedFamilyInput>,
): Promise<{ familyId: FamilyId; adults: SeededAdult[] }> {
  const joined: { userId: string; memberId: MemberId }[] = [];
  let familyId: FamilyId | null = null;
  for (const adult of input.adults) {
    const [user] = await db
      .insert(users)
      .values({ email: adult.email, name: adult.name })
      .returning();
    if (familyId === null) {
      // Uncapped: one e2e server's database takes every spec's families, far more than FAMILY_CAP.
      // The cap's own e2e seeds the cap server's families here, then asks past it with the default.
      const result = await createFamilyWithOwner(db, user, input.family, { cap: Infinity });
      if (result.status !== "admitted") throw new Error("The family cap is full.");
      if (!result.created) throw new Error("The new user already had a family.");
      familyId = result.family.id;
    } else {
      const token = await activeInviteToken(db, familyId);
      if (!token) throw new Error("The family has no invite link.");
      const decision = await joinByInvite(db, user, token);
      if (decision.status !== "member") throw new Error(`Join refused: ${decision.status}`);
    }
    const [member] = await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.userId, user.id), eq(members.familyId, familyId)));
    joined.push({ userId: user.id, memberId: member.id });
  }
  if (familyId === null) throw new Error("No adults to seed.");

  const adults: SeededAdult[] = [];
  for (const [i, adult] of input.adults.entries()) {
    const { userId, memberId } = joined[i];
    const me = { id: memberId, familyId };
    await seedList(db, me, { items: adult.items, kids: [] });
    // One kid per transaction, as the kid form adds them: each gets its own created_at, and lists
    // of kids come out in the order given.
    const kidIds: MemberId[] = [];
    for (const kid of adult.kids) {
      kidIds.push(...(await seedList(db, me, { items: [], kids: [kid] })).kidIds);
    }
    const expires = new Date(Date.now() + SESSION_SECONDS * 1000);
    adults.push({ memberId, kidIds, sessionToken: await createTestSession(db, userId, expires) });
  }
  return { familyId, adults };
}
