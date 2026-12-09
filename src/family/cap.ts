/**
 * How many families the app holds (DER-89). Every row in `families` counts. Past it, starting a
 * family puts the user on the waitlist instead (createFamilyWithOwner in ./store.ts), until
 * `pnpm waitlist --approve` lets them in. Joining a family by invite is never capped.
 */
export const FAMILY_CAP = 35;

/**
 * The pg_advisory_xact_lock key a create holds while it counts families and inserts one ("FAMCAP"
 * in ASCII). The app takes no other advisory lock.
 */
export const FAMILY_CAP_LOCK = 0x46414d434150;
