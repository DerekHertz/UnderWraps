// Seeds the family-cap server (playwright.config.ts) before it starts (DER-89): FAMILY_CAP
// families, then per device size two people without one, each with a session. "late" has never
// asked; "approved" asked past the cap through createFamilyWithOwner, as the form does, and was
// approved through approveWaitlisted, as `pnpm waitlist --approve` does. Writes straight to the
// server's own disposable PGlite database, like e2e/prod-seed.ts, then hands the spec the sessions
// in a JSON file next to it. Run under tsx from the repo root, before `next start` opens the
// database.
import { writeFileSync } from "node:fs";
import { createTestSession } from "@/auth/test-mode";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { FAMILY_CAP } from "@/family/cap";
import { createFamilyWithOwner } from "@/family/store";
import { seedFamily, seedFamilyInput } from "@/family/testSeedFamily";
import { approveWaitlisted } from "@/family/waitlist";
import { capSeedFile, type CapSeed } from "./cap-sessions";

const SESSION_MS = 24 * 60 * 60 * 1000;

async function main() {
  const run = Date.now().toString(36);
  const db = await getDb();
  const seed: CapSeed = {};
  try {
    for (let i = 0; i < FAMILY_CAP; i++) {
      await seedFamily(
        db,
        seedFamilyInput.parse({
          family: `Filler ${i}`,
          adults: [
            { name: `Filler ${i}`, email: `filler-${i}-${run}@example.test`, items: [], kids: [] },
          ],
        }),
      );
    }
    for (const project of ["phone", "laptop"]) {
      const person = async (name: string) => {
        const [user] = await db
          .insert(users)
          .values({ name, email: `${name.toLowerCase()}-${project}-${run}@example.test` })
          .returning();
        const expires = new Date(Date.now() + SESSION_MS);
        return { user, sessionToken: await createTestSession(db, user.id, expires) };
      };
      const late = await person("Late");
      const approved = await person("Approved");
      const asked = await createFamilyWithOwner(db, approved.user, "Asked early");
      if (asked.status !== "waitlisted") throw new Error("The cap server isn't at the cap.");
      if ((await approveWaitlisted(db, approved.user.email!)) !== "approved") {
        throw new Error("Could not approve the seeded waitlist entry.");
      }
      seed[project] = { late: late.sessionToken, approved: approved.sessionToken };
    }
  } finally {
    const client = (db as unknown as { $client?: { close?: () => Promise<void> } }).$client;
    await client?.close?.();
  }
  writeFileSync(capSeedFile(), JSON.stringify(seed));
  console.log(`Seeded ${FAMILY_CAP} families and the cap spec's sessions.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
