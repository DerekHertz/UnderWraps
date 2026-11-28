// Bulk import's sizes (#59), shared by the import screen and the server.

/** Drafts a list may hold at once: two full imports. Review some before importing more. */
export const DRAFTS_MAX = 50;

/**
 * Drafts one lookup call takes, looked up side by side. Server actions run one at a time per tab,
 * so the parallelism lives inside the call.
 */
export const LOOKUP_CHUNK = 3;
