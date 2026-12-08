import { z } from "zod";
import type { MemberId } from "@/db/ids";
import { KID_NAME_MAX } from "./limits";

// Shapes only: who may add, rename or remove a kid comes from the session and kid_managers.

export { KID_NAME_MAX };

export const kidNameInput = z
  .string({ error: "Give them a name." })
  .trim()
  .min(1, "Give them a name.")
  .max(KID_NAME_MAX, `Use ${KID_NAME_MAX} characters or fewer.`);

/** Lowercased, as Postgres returns uuids, so it compares equal to an id from the session. */
export const memberIdInput = z.uuid().transform((id) => id.toLowerCase() as MemberId);
