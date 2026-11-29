/**
 * Motion durations that JavaScript has to know about. They mirror the --duration-* tokens in
 * theme.css; tokens.test.ts fails if the two drift apart.
 *
 * The untie (DESIGN.md "The wish bundle"): the knot lifts and the flaps fold away over UNTIE_MS,
 * and the opened wish comes up OPEN_AFTER_MS after the tap, while the cloth is still settling.
 */
export const UNTIE_MS = 500;
export const OPEN_AFTER_MS = 380;
export const SHEET_MS = 280;
export const REDUCED_MS = 120;

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Read at the moment of interaction, so a change in OS settings applies to the next tap. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}
