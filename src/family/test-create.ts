import type { Db } from "@/db";
import {
  createFamilyWithOwner,
  type CreateFamilyOptions,
  type CreateFamilyResult,
  type FamilyUser,
} from "./store";

/** A create that a test expects to be let in (under the cap): its result, or a throw. */
export async function admitted(create: Promise<CreateFamilyResult>) {
  const result = await create;
  if (result.status !== "admitted") throw new Error("Expected a family, got the waitlist.");
  return result;
}

/**
 * createFamilyWithOwner with no cap, for tests that aren't about it: they share one database across
 * many cases and build more than FAMILY_CAP families in it. The cap's own tests set theirs.
 */
export function uncappedFamily(
  db: Db,
  user: FamilyUser,
  name: string,
  options: Omit<CreateFamilyOptions, "cap"> = {},
) {
  return admitted(createFamilyWithOwner(db, user, name, { ...options, cap: Infinity }));
}
