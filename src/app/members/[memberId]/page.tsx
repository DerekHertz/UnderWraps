import type { Metadata } from "next";
import { Suspense } from "react";
import { listTitle, managedBy, privacyNote, storeOf, wishCount } from "@/lists/labels";
import type { ItemClaim } from "@/lists/listView";
import { getMemberList } from "@/lists/queries";
import { GiverBundle } from "@/ui/bundle/GiverBundle";
import { Pile } from "@/ui/bundle/Pile";
import { PileFilter } from "@/ui/bundle/PileFilter";
import { giverWrap } from "@/ui/bundle/wrap";
import { claimedBy, claimedByMe, type Claim } from "@/ui/claim";
import { clothFor } from "@/ui/cloth/cloth";
import { EmptyState } from "@/ui/EmptyState";
import { FreshOnReturn } from "@/ui/FreshOnReturn";
import { Icon } from "@/ui/icons";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { nameFit } from "@/ui/shell/nameFit";
import { MemberListSkeleton } from "@/ui/shell/RouteLoading";
import { SignedInHeader } from "../../SignedInHeader";
import { ClaimControl } from "./ClaimControl";
import { OffListGifts } from "./OffListGifts";
import { RemoveMember } from "./RemoveMember";

/**
 * The tab names whose list it is (#85), so history and tabs can tell people apart. This page is
 * only ever a giver's view (your own id goes to /my-list), so the owner's name gives nothing away.
 */
export async function generateMetadata({
  params,
}: PageProps<"/members/[memberId]">): Promise<Metadata> {
  const { list } = await getMemberList((await params).memberId);
  return { title: listTitle(list.owner.displayName) };
}

/**
 * A family member's list as a giver sees it (mockups/under-wraps-r2/giver.html): their name on their
 * cloth, then their wishes as bundles, each tied as tightly as it is spoken for, in the cloth of
 * whoever has it. Your own id redirects to /my-list, so this page always has wrapping to show.
 */
export default function MemberListPage({ params }: PageProps<"/members/[memberId]">) {
  return (
    <>
      <SignedInHeader current="family" />
      <FreshOnReturn />
      <main>
        <Suspense fallback={<MemberListSkeleton />}>
          <MemberList params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function MemberList({ params }: Pick<PageProps<"/members/[memberId]">, "params">) {
  const { viewerId, list, removal } = await getMemberList((await params).memberId);
  const { owner, items, wrapCloths, groupPeople, offList } = list;
  const ownerCloth = clothFor(owner.id);
  const open = items.filter((item) => !item.claim).length;
  const yours = items.filter((item) => item.claim?.byMe || item.claim?.group?.imIn).length;
  const kid = owner.kind === "kid";
  return (
    <>
      <Band
        cloth={ownerCloth}
        back={{ href: "/", label: "Family" }}
        action={
          removal && (
            <RemoveMember
              member={{ id: owner.id, displayName: owner.displayName, itemCount: items.length }}
              blockedBy={removal.blockedBy}
            />
          )
        }
      >
        <div className="band-row">
          <div className="band-name-box">
            <h1 className="band-name wrap-anywhere" style={nameFit(owner.displayName)}>
              {owner.displayName}
            </h1>
            <p className="band-sub">
              {kid && <>Kid · {managedBy(owner.managers, viewerId)} · </>}
              {wishCount(items.length)}
              {items.length > 0 && <> · {open === 0 ? "all under wraps" : `${open} still open`}</>}
              {yours > 0 && <> · you’re getting {yours}</>}
            </p>
          </div>
        </div>
      </Band>
      <SnowSheet>
        {items.length === 0 ? (
          <EmptyState title={`${owner.displayName} hasn't added anything yet`} cloth="kasuri">
            Their wishes will show up here as soon as they add some.
          </EmptyState>
        ) : (
          <PileFilter
            counts={{ all: items.length, open, wrapped: items.length - open }}
            note={
              <p className="secret secret-name">
                <Icon name="lock" size={17} strokeWidth={1.7} />
                {privacyNote(owner.displayName)}
              </p>
            }
          >
            <Pile label={`${owner.displayName}'s wishes`} cloth={ownerCloth}>
              {items.map((item) => {
                const claim = claimOf(item.claim);
                const claimerCloth = wrapCloths[item.id] ?? ownerCloth;
                return (
                  <GiverBundle
                    key={item.id}
                    wish={{
                      id: item.id,
                      title: item.title,
                      priceCents: item.priceCents,
                      imageUrl: item.imageUrl,
                      priority: item.priority,
                      url: item.url,
                      store: storeOf(item.url),
                      note: item.note,
                    }}
                    wrap={giverWrap(claim, claimerCloth)}
                    ownerCloth={ownerCloth}
                    ownerName={owner.displayName}
                    actions={
                      <ClaimControl
                        itemId={item.id}
                        claimId={item.claim?.id ?? null}
                        claim={claim}
                        people={groupPeople[item.id] ?? null}
                        ownerName={owner.displayName}
                      />
                    }
                  />
                );
              })}
            </Pile>
          </PileFilter>
        )}
        <OffListGifts
          recipient={{ id: owner.id, displayName: owner.displayName }}
          gifts={offList}
        />
      </SnowSheet>
    </>
  );
}

function claimOf(claim: ItemClaim | null): Claim {
  if (!claim) return { status: "open" };
  const { bought, group } = claim;
  return claim.byMe
    ? claimedByMe({ bought, group }).claim
    : claimedBy(claim.claimerName, { bought, group }).claim;
}
