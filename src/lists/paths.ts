import type { MemberId } from "@/db/ids";

/** Where you edit your own list (#7). Your own `/members/[id]` sends you there. */
export const MY_LIST_PATH = "/my-list";

/** A family member's list. */
export function memberPath(memberId: MemberId): string {
  return `/members/${memberId}`;
}
