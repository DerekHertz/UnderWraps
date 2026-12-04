// Mutants of the two claim-redaction layers: each one leaks a claim to the list's owner, and
// the redaction suites must fail on every one of them. scripts/redaction-mutation.mjs applies them
// to a scratch copy of the working tree, never to the checkout itself.

/** The suites that guard redaction, run once unmutated and once per mutant. */
export const SUITES = [
  "src/db/claims.test.ts",
  "src/claims/redaction.test.ts",
  "src/claims/ownerMarkup.test.tsx",
  "src/claims/groupBlock.test.tsx",
  "src/lists/listView.test.ts",
];

const EDITS = {
  sqlList: {
    file: "src/db/claims.ts",
    find: ".where(and(eq(claims.ownerMemberId, listOwner), ne(claims.ownerMemberId, viewer)))",
    replace: ".where(eq(claims.ownerMemberId, listOwner))",
  },
  sqlCounts: {
    file: "src/db/claims.ts",
    find: ".where(ne(claims.ownerMemberId, viewer))\n    .groupBy(claims.ownerMemberId);",
    replace: ".groupBy(claims.ownerMemberId);",
  },
  ownerDto: {
    file: "src/claims/redaction.ts",
    find: "if (list.owner.id === viewer.id) return ownerView(list);",
    replace:
      'if (list.owner.id === viewer.id) return { ...viewerView(list, viewer), viewerIs: "owner" };',
  },
};

/** Each mutant, the edits it makes, and the suites that must fail on it. */
export const MUTANTS = [
  {
    id: "sql-list",
    why: "claimsVisibleTo returns the owner's own claims",
    edits: [EDITS.sqlList],
    killedBy: ["src/db/claims.test.ts"],
    fails: ["the list owner sees no claims on their own list"],
  },
  {
    id: "sql-counts",
    why: "claimedCountsVisibleTo counts the owner's own claimed wishes",
    edits: [EDITS.sqlCounts],
    killedBy: ["src/db/claims.test.ts"],
    fails: ["never counts the viewer's own list, though it has a claim"],
  },
  {
    id: "owner-dto",
    why: "the owner's view carries each wish's claim",
    edits: [EDITS.ownerDto],
    killedBy: ["src/claims/redaction.test.ts"],
    fails: ["owner view stays claim-free even when claims were loaded for it"],
  },
  {
    id: "both-layers",
    why: "the SQL and the owner's view both let the claim through",
    edits: [EDITS.sqlList, EDITS.ownerDto],
    killedBy: ["src/db/claims.test.ts", "src/claims/redaction.test.ts"],
    fails: [
      "the list owner sees no claims on their own list",
      "owner view stays claim-free even when claims were loaded for it",
    ],
  },
];

/** `source` with `edit` applied; throws unless its anchor occurs exactly once. */
export function mutate(source, edit) {
  const count = source.split(edit.find).length - 1;
  if (count !== 1) {
    throw new Error(
      `mutant anchor occurs ${count} times in ${edit.file} (expected once); update scripts/redaction-mutants.mjs: ${edit.find}`,
    );
  }
  return source.replace(edit.find, () => edit.replace);
}

/**
 * Whether the runs prove the suites guard redaction: the unmutated tree passes, and every mutant
 * fails each suite named in its `killedBy`. Each run is `{ id, exitCode, failedSuites }`, with the
 * unmutated run's id "control". Expected assertions must fail too; suite-loading errors do not kill a mutant.
 */
export function verdict(runs, mutants = MUTANTS) {
  const problems = [];
  const control = runs.find((r) => r.id === "control");
  if (!control) problems.push("no control run");
  else if (control.exitCode !== 0 || control.failedSuites.length > 0) {
    problems.push(
      `control: the unmutated suites fail (${control.failedSuites.join(", ") || `exit ${control.exitCode}`}); fix them first`,
    );
  }
  for (const mutant of mutants) {
    const run = runs.find((r) => r.id === mutant.id);
    if (!run) {
      problems.push(`${mutant.id}: never ran`);
      continue;
    }
    if (run.exitCode === 0) problems.push(`${mutant.id}: survived (${mutant.why})`);
    const missed = mutant.killedBy.filter((suite) => !run.failedSuites.includes(suite));
    if (missed.length > 0) problems.push(`${mutant.id}: ${missed.join(", ")} did not fail`);
    for (const expected of mutant.fails) {
      if (!run.failedTests.some((name) => name.includes(expected))) {
        problems.push(`${mutant.id}: expected assertion did not fail: ${expected}`);
      }
    }
  }
  return problems;
}

/**
 * The environment for a mutation run: PGlite only, so it drops every input that could point a test
 * at a real database (DATABASE_URL, DATABASE_URL_UNPOOLED, TEST_POSTGRES_URL and every PG* variable,
 * which node-postgres reads) and GitHub Actions' CI worker default. Names match in any case, as
 * Windows environment names do. The caller's object is not changed.
 */
export function mutationEnvironment(input) {
  const strip = new Set([
    "DATABASE_URL",
    "DATABASE_URL_UNPOOLED",
    "TEST_POSTGRES_URL",
    "GITHUB_ACTIONS",
  ]);
  return Object.fromEntries(
    Object.entries(input).filter(([key]) => {
      const name = key.toUpperCase();
      return !strip.has(name) && !name.startsWith("PG");
    }),
  );
}
