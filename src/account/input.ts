import { z } from "zod";
import { DISPLAY_NAME_MAX } from "./limits";

// Shapes only: whose name changes comes from the session.

export { DISPLAY_NAME_MAX };

export const displayNameInput = z
  .string({ error: "Add your name." })
  .trim()
  .min(1, "Add your name.")
  .max(DISPLAY_NAME_MAX, `Use ${DISPLAY_NAME_MAX} characters or fewer.`);
