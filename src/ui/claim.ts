/**
 * What the person looking at a gift is allowed to know about its claim.
 *
 * The owner of a list never learns anything about claims, so the owner variant has no claim field at
 * all: there is nothing to leak. Everyone else sees one of three states.
 */
export type Claim =
  { status: "open" } | { status: "mine" } | { status: "other"; claimerName: string };

export type ClaimMark = Exclude<Claim, { status: "open" }>;

export type OwnerViewer = { role: "owner" };
export type MemberViewer = { role: "member"; claim: Claim };
export type TileViewer = OwnerViewer | MemberViewer;

export const OWNER: OwnerViewer = { role: "owner" };
export const OPEN: MemberViewer = { role: "member", claim: { status: "open" } };
export const CLAIMED_BY_ME: MemberViewer = { role: "member", claim: { status: "mine" } };
export function claimedBy(claimerName: string): MemberViewer {
  return { role: "member", claim: { status: "other", claimerName } };
}

/** The claim mark to show, or null when there is none (an open gift, or the owner looking). */
export function visibleClaim(viewer: TileViewer): ClaimMark | null {
  if (viewer.role === "owner") return null;
  return viewer.claim.status === "open" ? null : viewer.claim;
}
