import { z } from "zod";
import { DISPLAY_NAME_MAX } from "./limits";

// Parsers for what the account page sends. Shapes only: whose name changes comes from the session.

export { DISPLAY_NAME_MAX };

/** Your name in your family, as `members_display_name_length` allows it. */
export const displayNameInput = z
  .string({ error: "Add your name." })
  .trim()
  .min(1, "Add your name.")
  .max(DISPLAY_NAME_MAX, `Use ${DISPLAY_NAME_MAX} characters or fewer.`);
