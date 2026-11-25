import { z } from "zod";
import type { MemberId } from "@/db/ids";

// Parsers for what the kids screen sends. Shapes only: who may add, rename or remove a kid comes
// from the session and the kid_managers table, never from these values.

export const KID_NAME_MAX = 80;

/** A kid's display name, as `members_display_name_length` allows it. */
export const kidNameInput = z
  .string({ error: "Give them a name." })
  .trim()
  .min(1, "Give them a name.")
  .max(KID_NAME_MAX, `Keep the name under ${KID_NAME_MAX} characters.`);

/**
 * A member id from a form field or URL, in the lowercase spelling Postgres stores and returns, so
 * it compares equal to an id from the session. Anything that isn't a uuid is nobody.
 */
export const memberIdInput = z.uuid().transform((id) => id.toLowerCase() as MemberId);
