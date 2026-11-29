import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { managedBy, storeOf, wishCount } from "@/lists/labels";
import type { ItemClaim, ViewerListItem } from "@/lists/listView";
import { getMemberList } from "@/lists/queries";
import { claimedBy, claimedByMe, OPEN, type MemberViewer } from "@/ui/claim";
import { EmptyState } from "@/ui/EmptyState";
import { FreshOnReturn } from "@/ui/FreshOnReturn";
import { GiftPile } from "@/ui/GiftPile";
import { Icon } from "@/ui/icons";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { Skeleton, SkeletonTile } from "@/ui/Skeleton";
import { WrappedTile, type GiftDisplay } from "@/ui/WrappedTile";
import { SignedInHeader } from "../../SignedInHeader";
import { SlimBand } from "@/ui/shell/Band";
import { ClaimControl } from "./ClaimControl";
import { RemoveMember } from "./RemoveMember";

export const metadata: Metadata = { title: "Family list" };

/** A family member's list: their wishes, wrapped up on the pile. */
export default function MemberListPage({ params }: PageProps<"/members/[memberId]">) {
  return (
    <>
      <Suspense>
        <SignedInHeader current="family" />
      </Suspense>
      <SlimBand />
      <FreshOnReturn />
      {/* overflow-x-clip: an untied gift in the outer column lays its cloth past the screen edge.
          Unclipped, a phone widens the page to fit it and the detail sheet, with its claim
          button, slides partly off screen. */}
      <main className="mx-auto w-full max-w-[1240px] overflow-x-clip px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Link
          href="/"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-soft no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <Suspense fallback={<ListLoading />}>
          <MemberList params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function MemberList({ params }: Pick<PageProps<"/members/[memberId]">, "params">) {
  const { viewerId, list, removal } = await getMemberList((await params).memberId);
  const { owner, items } = list;
  const kid = owner.kind === "kid";
  return (
    <>
      <section className="mt-1 mb-[30px] flex items-center gap-4 laptop:mt-2 laptop:mb-11 laptop:gap-[22px]">
        <PersonBundle memberId={owner.id} size={104} />
        <div className="min-w-0">
          <h1 className="break-words">{owner.displayName}&apos;s list</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-lead text-ink-soft">
            {kid && (
              <span className="rounded-control bg-berry-wash px-[7px] text-meta font-bold text-berry">
                Kid
              </span>
            )}
            {kid && <span>{managedBy(owner.managers, viewerId)} ·</span>}
            <span>{wishCount(items.length)}</span>
          </p>
          {removal && (
            <div className="mt-2">
              <RemoveMember
                member={{ id: owner.id, displayName: owner.displayName, itemCount: items.length }}
                blockedBy={removal.blockedBy}
              />
            </div>
          )}
        </div>
      </section>
      {items.length === 0 ? (
        <EmptyState title={`${owner.displayName} hasn't added anything yet`} cloth="kasuri">
          Their wishes will show up here as soon as they add some.
        </EmptyState>
      ) : (
        <GiftPile label={`${owner.displayName}'s wishes`}>
          {items.map((item) => (
            <Tile key={item.id} item={item} ownerName={owner.displayName} />
          ))}
        </GiftPile>
      )}
    </>
  );
}

function Tile({ item, ownerName }: { item: ViewerListItem; ownerName: string }) {
  const gift: GiftDisplay = {
    id: item.id,
    title: item.title,
    priceCents: item.priceCents,
    store: storeOf(item.url),
    note: item.note ?? undefined,
    url: item.url,
    imageUrl: item.imageUrl ?? undefined,
    priority: item.priority,
  };
  // Your own list redirects to /my-list, so this is always someone else's wish.
  const viewer = tileViewer(item.claim);
  return (
    <WrappedTile
      item={gift}
      ownerName={ownerName}
      viewer={viewer}
      claimSlot={
        <ClaimControl
          itemId={item.id}
          claimId={item.claim?.id ?? null}
          claim={viewer.claim}
          ownerName={ownerName}
        />
      }
    />
  );
}

function tileViewer(claim: ItemClaim | null): MemberViewer {
  if (!claim) return OPEN;
  const { bought, group } = claim;
  return claim.byMe
    ? claimedByMe({ bought, group })
    : claimedBy(claim.claimerName, { bought, group });
}

function ListLoading() {
  return (
    <>
      <div className="mt-1 mb-[30px] flex items-center gap-4 laptop:mt-2 laptop:mb-11">
        <Skeleton className="size-16 rounded-full" />
        <Skeleton className="h-10 w-56" />
      </div>
      <GiftPile label="Loading">
        <SkeletonTile />
        <SkeletonTile />
      </GiftPile>
    </>
  );
}
