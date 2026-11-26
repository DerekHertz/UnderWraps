import { z } from "zod";

// Parsers for what the account page sends. Shapes only: whose name changes comes from the session.

export const DISPLAY_NAME_MAX = 80;

/** Your name in your family, as `members_display_name_length` allows it. */
export const displayNameInput = z
  .string({ error: "Add your name." })
  .trim()
  .min(1, "Add your name.")
  .max(DISPLAY_NAME_MAX, `Keep the name under ${DISPLAY_NAME_MAX} characters.`);
