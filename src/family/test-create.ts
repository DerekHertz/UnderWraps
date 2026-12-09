import type { CreateFamilyResult } from "./store";

/** A create that a test expects to be let in (under the cap): its result, or a throw. */
export async function admitted(create: Promise<CreateFamilyResult>) {
  const result = await create;
  if (result.status !== "admitted") throw new Error("Expected a family, got the waitlist.");
  return result;
}
