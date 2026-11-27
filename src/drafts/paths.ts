import type { MemberId } from "@/db/ids";

/** Import wishes from pasted links onto your own list (#59). */
export const MY_LIST_IMPORT_PATH = "/my-list/import";

/** Import wishes onto a kid's list, for the adult who manages them. */
export function kidImportPath(kidId: MemberId): string {
  return `/members/${kidId}/import`;
}

/** Setting up the phone's share sheet to send links to the app. */
export const SHARE_HELP_PATH = "/help/share";

/** Where a share sheet sends a link: opens the new-wish sheet on your list with it filled in. */
export const ADD_PATH = "/add";
