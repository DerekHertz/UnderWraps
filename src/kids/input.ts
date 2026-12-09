import { z } from "zod";
import type { MemberId } from "@/db/ids";
import { KID_NAME_MAX } from "./limits";

// Shapes only. Adding a kid needs the session's adult to still be in the family; renaming or
// removing one also needs their kid_managers link to that kid.

export { KID_NAME_MAX };

export const kidNameInput = z
  .string({ error: "Give them a name." })
  .trim()
  .min(1, "Give them a name.")
  .max(KID_NAME_MAX, `Use ${KID_NAME_MAX} characters or fewer.`);

/** Lowercased, as Postgres returns uuids, so it compares equal to an id from the session. */
export const memberIdInput = z.uuid().transform((id) => id.toLowerCase() as MemberId);
