// When the database aborts a leave or remove as a deadlock (40P01) or serialization failure
// (40001), the user gets "retry", not an error page. The real deadlock, against the previous
// release's join, is in ./rollout.postgres.test.ts; here any transaction fails with each code.
import { describe, expect, it } from "vitest";
import type { Db } from "@/db";
import type { FamilyId, MemberId } from "@/db/ids";
import { leaveFamily, removeMember } from "./store";

const FAMILY = "00000000-0000-4000-8000-000000000001" as FamilyId;
const ANN = "00000000-0000-4000-8000-000000000002" as MemberId;
const BEN = "00000000-0000-4000-8000-000000000003" as MemberId;

/** A database whose every transaction fails with `error`, the way drizzle reports it. */
function failingWith(error: unknown): Db {
  return {
    transaction: async () => {
      throw error;
    },
  } as unknown as Db;
}

function pgError(code: string) {
  return Object.assign(new Error(`postgres ${code}`), { code });
}

describe.each(["40P01", "40001"])("a transaction aborted with %s", (code) => {
  for (const [how, error] of [
    ["from the driver", pgError(code)],
    ["wrapped by drizzle", new Error("Failed query", { cause: pgError(code) })],
  ] as const) {
    it(`is "retry" for leave and remove (${how})`, async () => {
      const db = failingWith(error);
      expect(await leaveFamily(db, "ann-user", ANN, "Whitfield")).toEqual({ status: "retry" });
      expect(await removeMember(db, { id: ANN, familyId: FAMILY }, BEN)).toEqual({
        status: "retry",
      });
    });
  }
});

it("still throws any other database error", async () => {
  const db = failingWith(pgError("23503"));
  await expect(leaveFamily(db, "ann-user", ANN, null)).rejects.toThrow("postgres 23503");
  await expect(removeMember(db, { id: ANN, familyId: FAMILY }, BEN)).rejects.toThrow(
    "postgres 23503",
  );
});
