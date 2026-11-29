/**
 * Text inputs (DESIGN.md "Inputs"): white, a 1.5px line border, 11px corners, at least 48px tall,
 * a berry caret (globals.css). An invalid field takes a berry border; its message says why.
 */
export const FIELD =
  "min-h-12 w-full min-w-0 rounded-control border-[1.5px] border-line bg-surface px-[13px] py-[11px] text-body text-ink placeholder:text-ink-soft hover:border-ink-soft aria-invalid:border-berry";

/**
 * The same field as a box with an input inside, for a field that shares its box with a "$" or a
 * picture: FIELD_BOX draws the border and takes the berry focus ring for the input in it, and
 * FIELD_INPUT is the bare input. Its placeholder is ink-soft, as FIELD's is (AA on the surface).
 */
export const FIELD_BOX =
  "flex min-h-12 w-full min-w-0 items-center gap-2 rounded-control border-[1.5px] border-line bg-surface px-[13px] hover:border-ink-soft focus-within:border-ink focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-berry has-[[aria-invalid]]:border-berry";
export const FIELD_INPUT =
  "min-w-0 flex-1 bg-transparent py-[11px] text-ink outline-none placeholder:text-ink-soft";

/** A field's label, above it in 600. */
export const LABEL = "text-label font-semibold";
