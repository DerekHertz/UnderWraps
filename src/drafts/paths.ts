import type { MemberId } from "@/db/ids";

export const MY_LIST_IMPORT_PATH = "/my-list/import";

export function kidImportPath(kidId: MemberId): string {
  return `/members/${kidId}/import`;
}

export const SHARE_HELP_PATH = "/help/share";

export const ADD_PATH = "/add";
