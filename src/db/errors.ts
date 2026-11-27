/**
 * Postgres 23503, as any of our drivers report it (drizzle wraps the driver's error in `cause`).
 * A write that hits one usually raced a delete: the row it points at (a list, a member, an item)
 * went away after the caller looked it up, for example because its owner just left the family.
 */
export function isForeignKeyViolation(error: unknown): boolean {
  return pgCode(error) === "23503";
}

/**
 * Postgres 40P01 (deadlock detected) or 40001 (serialization failure): the database aborted the
 * whole transaction, so nothing it wrote stays, and running it again from the start is safe. Our
 * own writers never deadlock with each other (src/family/lock.ts); during a deploy, a request still
 * on the previous release takes its locks in another order and can.
 */
export function isTransactionConflict(error: unknown): boolean {
  const code = pgCode(error);
  return code === "40P01" || code === "40001";
}

function pgCode(error: unknown): unknown {
  const pg = error instanceof Error && error.cause ? error.cause : error;
  return (pg as { code?: unknown } | null)?.code;
}
