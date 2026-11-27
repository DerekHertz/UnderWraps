import type { VisibleClaim } from "@/db/claims";
import type {
  ItemClaim,
  ItemGroup,
  ListItem,
  ListView,
  Member,
  OwnerListView,
  Viewer,
  ViewerListView,
} from "@/lists/listView";

/** A list as loaded, before anyone decided what the viewer may see of its claims. */
export type UnredactedList = { owner: Member; items: ListItem[]; claims: VisibleClaim[] };

/**
 * The one step between a loaded list and anything a page renders, serializes or returns. The list's
 * owner gets an OwnerListView: each wish rebuilt field by field, so no claim key exists on it, even
 * if one was loaded. Everyone else in the family (a kid's managers too) gets each wish's claim.
 *
 * claimsVisibleTo already returns nothing to the owner; this keeps the owner's view claim-free by
 * construction as well, so it holds even if that query changes.
 */
export function redactForViewer(list: UnredactedList, viewer: Viewer): ListView {
  if (list.owner.id === viewer.id) return ownerView(list);
  return viewerView(list, viewer);
}

function ownerView({ owner, items }: UnredactedList): OwnerListView {
  return { viewerIs: "owner", owner, items: items.map(wishOnly) };
}

function viewerView({ owner, items, claims }: UnredactedList, viewer: Viewer): ViewerListView {
  const claimOf = new Map(claims.map((c) => [c.itemId, c]));
  return {
    viewerIs: "family",
    owner,
    items: items.map((item) => ({
      ...wishOnly(item),
      claim: asSeenBy(claimOf.get(item.id), viewer),
    })),
  };
}

/** Exactly the wish's own fields, whatever else the loaded row carried. */
function wishOnly({ id, title, url, priceCents, note, imageUrl, priority }: ListItem): ListItem {
  return { id, title, url, priceCents, note, imageUrl, priority };
}

function asSeenBy(claim: VisibleClaim | undefined, viewer: Viewer): ItemClaim | null {
  if (!claim) return null;
  const byMe = claim.claimerMemberId === viewer.id;
  return {
    id: claim.id,
    byMe,
    claimerName: claim.claimerName,
    bought: claim.bought,
    group: groupAsSeenBy(claim, viewer, byMe),
  };
}

/**
 * A claim is a group gift while it is open to chip-in or anyone is in it. Everyone sees how many
 * are in; only the people in it see who.
 */
function groupAsSeenBy(claim: VisibleClaim, viewer: Viewer, byMe: boolean): ItemGroup | null {
  const { chipInOpen, contributors } = claim;
  if (!chipInOpen && contributors.length === 0) return null;
  const imIn = contributors.some((c) => c.memberId === viewer.id);
  return {
    open: chipInOpen,
    count: contributors.length + 1,
    imIn,
    names: byMe || imIn ? [claim.claimerName, ...contributors.map((c) => c.name)] : null,
  };
}
