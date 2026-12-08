import type { MemberId } from "@/db/ids";

export const KIDS_PATH = "/kids";

export function kidListPath(kidId: MemberId): string {
  return `/members/${kidId}/edit`;
}
