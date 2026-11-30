// Seeds the production server with sessions (playwright.config.ts) before it starts: one family per
// test that needs one, on each device size, each with signed-in adults (#97). A production build
// has no test sign-in, so this writes straight to the server's own disposable PGlite database,
// through the same seedFamily() as /test/seed-family, then hands the specs each adult's session in
// a JSON file next to it. Run under tsx from the repo root, before `next start` opens the database.
import { writeFileSync } from "node:fs";
import { getDb } from "@/db";
import { seedFamily, seedFamilyInput } from "@/family/testSeedFamily";
import { PROD_FAMILY, PROD_SLOTS, prodSeedFile, type ProdSeed } from "./prod-sessions";

const WISHES = [
  { title: "Enamel camp mugs", url: "https://camp.example/mugs", priceCents: 28_00 },
  { title: "Field guide to mushrooms", url: "https://books.example/mushrooms", priceCents: 19_00 },
  { title: "Wool blanket", url: "https://home.example/blanket", priceCents: 120_00 },
];

async function main() {
  const run = Date.now().toString(36);
  const db = await getDb();
  const seed: ProdSeed = {};
  try {
    for (const project of ["phone", "laptop"]) {
      for (const slot of PROD_SLOTS) {
        const email = (name: string) => `${name}-${project}-${slot}-${run}@example.test`;
        const { adults } = await seedFamily(
          db,
          seedFamilyInput.parse({
            family: PROD_FAMILY,
            adults: [
              { name: "Ann Lindqvist", email: email("ann"), items: WISHES, kids: [] },
              { name: "Ben Okafor", email: email("ben"), items: [], kids: [] },
              { name: "Cal Lindqvist", email: email("cal"), items: [], kids: [] },
            ],
          }),
        );
        const [ann, ben, cal] = adults;
        seed[`${project}/${slot}`] = { ann, ben, cal, wishes: WISHES.map((w) => w.title) };
      }
    }
  } finally {
    const client = (db as unknown as { $client?: { close?: () => Promise<void> } }).$client;
    await client?.close?.();
  }
  writeFileSync(prodSeedFile(), JSON.stringify(seed));
  console.log(`Seeded ${Object.keys(seed).length} families for the production server's specs.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
