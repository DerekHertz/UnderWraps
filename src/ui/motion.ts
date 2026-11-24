/**
 * Motion durations that JavaScript has to know about. They mirror the --duration-* tokens in
 * theme.css; tokens.test.ts fails if the two drift apart.
 */
export const UNWRAP_MS = 600;
export const SHEET_MS = 280;
export const REDUCED_MS = 120;

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Read at the moment of interaction, so a change in OS settings applies to the next tap. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}
