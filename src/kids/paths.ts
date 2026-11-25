import type { MemberId } from "@/db/ids";

/** The "Kids I manage" screen. */
export const KIDS_PATH = "/kids";

/** "Edit {kid}'s list": the My list editor on a kid's list, for the adult who manages them. */
export function kidListPath(kidId: MemberId): string {
  return `/members/${kidId}/edit`;
}
