import type { MemberId } from "@/db/ids";

export const MY_LIST_PATH = "/my-list";

export function memberPath(memberId: MemberId): string {
  return `/members/${memberId}`;
}
