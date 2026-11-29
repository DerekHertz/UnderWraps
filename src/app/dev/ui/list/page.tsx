import type { Metadata } from "next";
import { GiverBundle } from "@/ui/bundle/GiverBundle";
import { Pile } from "@/ui/bundle/Pile";
import { PileFilter } from "@/ui/bundle/PileFilter";
import { giverWrap } from "@/ui/bundle/wrap";
import { ClaimSlot } from "@/ui/ClaimSlot";
import { Icon } from "@/ui/icons";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { AppBar } from "@/ui/shell/AppBar";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { DEV_HREFS, OWNER, RUTH_WISHES, VIEWER } from "../fixtures";

export const metadata: Metadata = { title: "Ruth's list · dev" };

/**
 * Ruth's list as a giver sees it, from the gallery's fake data, for side-by-side review with
 * mockups/under-wraps-r2/giver.html. The same components as /members/[memberId]; the claim buttons
 * do nothing here.
 */
export default function DevGiverListPage() {
  const open = RUTH_WISHES.filter((w) => w.claim.status === "open").length;
  const mine = RUTH_WISHES.filter(
    (w) => w.claim.status === "mine" || (w.claim.status === "other" && w.claim.group?.imIn),
  ).length;
  return (
    <>
      <SeasonScript fallback="xmas" />
      <AppBar current="family" viewer={VIEWER} hrefs={DEV_HREFS} />
      <main>
        <Band cloth={OWNER.cloth} back={{ href: "/dev/ui", label: "Family" }}>
          <div className="band-row">
            <div className="min-w-0">
              <h1>{OWNER.name}</h1>
              <p className="band-sub">
                {RUTH_WISHES.length} wishes · {open} still open · you’re getting {mine}
              </p>
            </div>
          </div>
        </Band>
        <SnowSheet>
          <PileFilter
            counts={{ all: RUTH_WISHES.length, open, wrapped: RUTH_WISHES.length - open }}
            note={
              <p className="secret">
                <Icon name="lock" size={17} strokeWidth={1.7} />
                Ruth can’t see any of the wrapping.
              </p>
            }
          >
            <Pile label={`${OWNER.name}'s wishes`} cloth={OWNER.cloth}>
              {RUTH_WISHES.map(({ wish, claim, claimer, people }) => (
                <GiverBundle
                  key={wish.id}
                  wish={wish}
                  wrap={giverWrap(claim, claimer?.cloth ?? OWNER.cloth)}
                  ownerCloth={OWNER.cloth}
                  ownerName={OWNER.name}
                  actions={<ClaimSlot claim={claim} people={people} ownerName={OWNER.name} />}
                />
              ))}
            </Pile>
          </PileFilter>
        </SnowSheet>
      </main>
    </>
  );
}
