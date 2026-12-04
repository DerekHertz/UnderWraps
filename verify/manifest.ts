import ts from "typescript";

/**
 * The journey's steps in order: what `pnpm verify` prints, numbers its screenshots by, and checks
 * verify/journey.spec.ts against. A step with `blocking: false` keeps the later steps running when
 * it fails, because none of them depend on it.
 */
export const STEPS = [
  { id: "sign-in", title: "Ann signs in" },
  { id: "create-family", title: "Ann creates the Whitfield family" },
  { id: "copy-invite", title: "Ann copies the invite link" },
  { id: "second-user-joins", title: "Ben opens the invite, signs in and joins" },
  { id: "add-kid", title: "Ann adds Maya, a kid she manages" },
  { id: "add-items", title: "Ann adds wishes with link and price" },
  { id: "add-kid-items", title: "Ann adds wishes to Maya's list" },
  {
    id: "autofill-link",
    title: "Ann pastes a product link and the editor fills in name, price and picture",
  },
  { id: "picture-on-list", title: "Ann saves it; her card shows the picture" },
  { id: "browse-member-list", title: "Ben browses Ann's list" },
  { id: "picture-in-detail", title: "Ben unwraps the mug and sees its picture" },
  { id: "unwrap-tile", title: "Ben unwraps a tile" },
  { id: "claim", title: "Ben claims it" },
  { id: "mark-bought", title: "Ben marks it bought and opens it to chip-in" },
  {
    id: "owner-view-no-claims",
    title: "Ann's own list shows no claims, and none reach her browser",
    blocking: false,
  },
  { id: "unclaim", title: "Ben unclaims it, confirming since it's bought", blocking: false },
  {
    id: "manager-sees-kid-claims",
    title: "Ann, Maya's manager, sees Ben's claim on Maya's list",
  },
  { id: "chip-in", title: "Ben opens Maya's LEGO to chip-in; Ann chips in", blocking: false },
  {
    id: "shopping-list",
    title: "Ben's shopping list: a solo gift bought, the group gift not counted",
    blocking: false,
  },
  {
    id: "shopping-list-contributor",
    title: "Ann's shopping list, from Account: in on Ben's group gift",
    blocking: false,
  },
  { id: "leave-blocked", title: "Ann, Maya's only manager, can't leave yet" },
  {
    id: "leave-family",
    title: "Cleo joins, then leaves from Account and lands on the no-family home",
    blocking: false,
  },
  {
    id: "remove-member",
    title: "Cleo rejoins; Ann, the family's creator, removes her from her page",
    blocking: false,
  },
  {
    id: "import-links",
    title: "Ben pastes a note with three shop links; each becomes a draft, looked up",
  },
  {
    id: "import-review",
    title: "Ben adds the mug with a note as a top wish, discards the kite, adds the rest",
  },
  {
    id: "share-add",
    title: "Ben shares a link to /add (text only, as Android apps do); the wish fills in",
  },
  { id: "account", title: "Ben opens Account from the header and renames himself" },
  { id: "sign-out", title: "Ben signs out from Account" },
] as const satisfies readonly { id: string; title: string; blocking?: false }[];

export type StepId = (typeof STEPS)[number]["id"];
export type StepSpec = { n: number; id: StepId; title: string; blocking: boolean };

/** The manifest's entry for the journey's `n`th step (1-based), which must be `id`. */
export function stepAt(n: number, id: string): StepSpec {
  const spec = STEPS[n - 1];
  if (!spec) {
    throw new Error(
      `journey step ${n} "${id}" is not in verify/manifest.ts (it lists ${STEPS.length})`,
    );
  }
  if (spec.id !== id) {
    throw new Error(
      `journey step ${n} is "${id}", but verify/manifest.ts lists "${spec.id}" there`,
    );
  }
  return { n, id: spec.id, title: spec.title, blocking: !("blocking" in spec) };
}

/** Manifest steps the journey never reached, given the ids it ran in order. */
export function stepsNotRun(ran: readonly string[]): { n: number; id: StepId }[] {
  return STEPS.slice(ran.length).map((s, i) => ({ n: ran.length + i + 1, id: s.id }));
}

/** The journey's literal step calls in source order, excluding comments and strings. */
export function journeyStepIds(source: string): string[] {
  const file = ts.createSourceFile("journey.spec.ts", source, ts.ScriptTarget.Latest, true);
  const ids: string[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "step"
    ) {
      const id = node.arguments[0];
      if (!id || !ts.isStringLiteralLike(id)) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
        throw new Error(`journey step call at line ${line + 1} must use a literal id`);
      }
      ids.push(id.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return ids;
}

/** Why the journey's step calls don't match the manifest; empty when they do. */
export function journeyProblems(ids: readonly string[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  ids.forEach((id, i) => {
    if (seen.has(id)) problems.push(`step "${id}" is called twice`);
    seen.add(id);
    try {
      stepAt(i + 1, id);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  });
  for (const { n, id } of stepsNotRun(ids)) problems.push(`journey never calls step ${n} "${id}"`);
  return problems;
}
