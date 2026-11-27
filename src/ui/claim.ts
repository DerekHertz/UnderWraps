/**
 * What the person looking at a gift is allowed to know about its claim.
 *
 * The owner of a list never learns anything about claims, so the owner variant has no claim field at
 * all: there is nothing to leak. Everyone else sees one of three states, with whether it's bought
 * and, for a group gift, how many are in.
 */

/**
 * A group gift (#52): still taking chip-ins or not, how many are in (organizer included), whether
 * you are, and who (organizer first), which only the people in it are told.
 */
export type ClaimGroup = { open: boolean; count: number; imIn: boolean; names: string[] | null };

export type Claim =
  | { status: "open" }
  | { status: "mine"; bought: boolean; group: ClaimGroup | null }
  | { status: "other"; claimerName: string; bought: boolean; group: ClaimGroup | null };

export type ClaimMark = Exclude<Claim, { status: "open" }>;

export type OwnerViewer = { role: "owner" };
export type MemberViewer = { role: "member"; claim: Claim };
export type TileViewer = OwnerViewer | MemberViewer;

type ClaimExtras = { bought?: boolean; group?: ClaimGroup | null };

export const OWNER: OwnerViewer = { role: "owner" };
export const OPEN: MemberViewer = { role: "member", claim: { status: "open" } };
/** A member viewer whose gift is claimed, so its claim is a ClaimMark. */
type ClaimedViewer = MemberViewer & { claim: ClaimMark };

export const CLAIMED_BY_ME: ClaimedViewer = claimedByMe();
export function claimedByMe({ bought = false, group = null }: ClaimExtras = {}): ClaimedViewer {
  return { role: "member", claim: { status: "mine", bought, group } };
}
export function claimedBy(
  claimerName: string,
  { bought = false, group = null }: ClaimExtras = {},
): ClaimedViewer {
  return { role: "member", claim: { status: "other", claimerName, bought, group } };
}

/** The claim mark to show, or null when there is none (an open gift, or the owner looking). */
export function visibleClaim(viewer: TileViewer): ClaimMark | null {
  if (viewer.role === "owner") return null;
  return viewer.claim.status === "open" ? null : viewer.claim;
}

/** "Group gift · 3 in", with "you're in" for a contributor. */
export function groupLabel(group: ClaimGroup): string {
  return `Group gift · ${group.count} in${group.imIn ? " · you're in" : ""}`;
}

/** "Ann", "Ann and Ben", "Ann, Ben and Cal". */
export function joinNames(names: string[]): string {
  return names.length <= 1
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
