/**
 * Postgres 23503, as any of our drivers report it (drizzle wraps the driver's error in `cause`).
 * A write that hits one usually raced a delete: the row it points at (a list, a member, an item)
 * went away after the caller looked it up, for example because its owner just left the family.
 */
export function isForeignKeyViolation(error: unknown): boolean {
  const pg = error instanceof Error && error.cause ? error.cause : error;
  return (pg as { code?: unknown } | null)?.code === "23503";
}
