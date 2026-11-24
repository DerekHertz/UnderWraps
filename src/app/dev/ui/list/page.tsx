import type { Metadata } from "next";
import Link from "next/link";
import { AppHeader } from "@/ui/AppHeader";
import { GiftPile } from "@/ui/GiftPile";
import { Icon } from "@/ui/icons";
import { MiniBundle } from "@/ui/MiniBundle";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { WrappedTile } from "@/ui/WrappedTile";
import { DemoClaimSlot } from "../DemoClaimSlot";
import { DEE_WISHES, OWNER_NAME, VIEWER } from "../fixtures";

export const metadata: Metadata = { title: "Aunt Dee's list · dev" };

/** A member's list built from the gallery's fake data, for side-by-side review with the mockup. */
export default function DevMemberListPage() {
  const open = DEE_WISHES.filter((w) => w.viewer.claim.status === "open").length;
  const mine = DEE_WISHES.filter((w) => w.viewer.claim.status === "mine").length;
  return (
    <>
      <SeasonScript fallback="xmas" />
      <AppHeader
        viewer={VIEWER}
        nav={[
          { href: "/dev/ui", label: "Family", current: true },
          { href: "/dev/ui#owner", label: "My list" },
        ]}
      />
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <Link
          href="/dev/ui"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-2 no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <section className="mt-1 mb-[30px] flex items-center gap-4 laptop:mt-2 laptop:mb-11 laptop:gap-[22px]">
          <MiniBundle personId="dee" name={OWNER_NAME} size="lg" />
          <div>
            <h1>{OWNER_NAME}&apos;s list</h1>
            <p className="mt-2 max-w-[46ch] text-lead text-ink-2">
              {DEE_WISHES.length} wishes · <b className="text-ink">{open} still open</b> ·
              you&apos;re getting {mine}
            </p>
          </div>
        </section>
        <GiftPile label={`${OWNER_NAME}'s wishes`}>
          {DEE_WISHES.map(({ item, viewer }) => (
            <WrappedTile
              key={item.id}
              item={item}
              ownerName={OWNER_NAME}
              viewer={viewer}
              claimSlot={<DemoClaimSlot claim={viewer.claim} ownerName={OWNER_NAME} />}
            />
          ))}
        </GiftPile>
      </main>
    </>
  );
}
