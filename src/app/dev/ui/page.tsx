import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AppHeader } from "@/ui/AppHeader";
import { Button, ButtonLink } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { CLAIMED_BY_ME, claimedBy, claimedByMe, OPEN, OWNER } from "@/ui/claim";
import { EmptyState } from "@/ui/EmptyState";
import { CLOTHS, clothFor, formatPrice } from "@/ui/gift";
import { GiftPile } from "@/ui/GiftPile";
import { Icon } from "@/ui/icons";
import { MiniBundle } from "@/ui/MiniBundle";
import { EventBanner, SeasonalEventBanner } from "@/ui/season/EventBanner";
import { FestiveToggle } from "@/ui/season/FestiveToggle";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { SkeletonTile } from "@/ui/Skeleton";
import { ClaimTag, GroupTag, NewBadge } from "@/ui/Tag";
import { WrappedTile } from "@/ui/WrappedTile";
import { ClaimSlot } from "@/ui/ClaimSlot";
import { DEE_WISHES, MY_WISHES, OCCASIONS, OWNER_NAME, VIEWER } from "./fixtures";

export const metadata: Metadata = { title: "Design system · dev" };

const wish = (id: string) => {
  const found = DEE_WISHES.find((w) => w.item.id === id);
  if (!found) throw new Error(`No fixture ${id}`);
  return found.item;
};

/** Every component and state, with fake data, for screenshots and visual review. Not product. */
export default function DevUiPage() {
  return (
    <>
      <SeasonScript fallback="xmas" />
      <AppHeader
        viewer={VIEWER}
        nav={[
          { href: "/dev/ui", label: "Gallery", current: true },
          { href: "/dev/ui/list", label: "Dee's list" },
        ]}
      />
      <main className="mx-auto w-full max-w-[1240px] px-4 pt-2 pb-16 laptop:px-12 laptop:pt-4 laptop:pb-24">
        <section className="grid gap-y-1 laptop:grid-cols-[minmax(0,1fr)_auto] laptop:items-end laptop:gap-x-10">
          <h1>Design system</h1>
          <p className="max-w-[46ch] text-lead text-ink-2 laptop:col-start-1">
            Tokens, primitives and the furoshiki tile, with fake data. Tap a gift to untie it.
          </p>
          <div className="mt-3.5 flex items-center justify-between gap-x-2.5 gap-y-1.5 sm:justify-start laptop:col-start-2 laptop:row-span-2 laptop:row-start-1 laptop:mt-0">
            <SeasonalEventBanner occasions={OCCASIONS} />
            <FestiveToggle />
          </div>
        </section>

        <Section id="tiles" title="Gift tiles" note="viewer: open, claimed by you, someone else">
          <GiftPile label="Tile states, viewer">
            <WrappedTile
              item={wish("d1")}
              ownerName={OWNER_NAME}
              viewer={CLAIMED_BY_ME}
              claimSlot={<ClaimSlot claim={CLAIMED_BY_ME.claim} ownerName={OWNER_NAME} />}
            />
            <WrappedTile
              item={wish("d2")}
              ownerName={OWNER_NAME}
              viewer={OPEN}
              claimSlot={<ClaimSlot claim={OPEN.claim} ownerName={OWNER_NAME} />}
            />
            <WrappedTile
              item={wish("d3")}
              ownerName={OWNER_NAME}
              viewer={claimedBy("Grandma Ruth")}
              claimSlot={
                <ClaimSlot claim={claimedBy("Grandma Ruth").claim} ownerName={OWNER_NAME} />
              }
            />
            <WrappedTile
              item={wish("d6")}
              ownerName={OWNER_NAME}
              viewer={OPEN}
              claimSlot={<ClaimSlot claim={OPEN.claim} ownerName={OWNER_NAME} />}
            />
          </GiftPile>
        </Section>

        <Section id="owner" title="Owner view" note="your own wishes: no claim info, ever">
          <GiftPile label="Tile states, owner">
            {MY_WISHES.map((item) => (
              <WrappedTile key={item.id} item={item} ownerName="Jordan" viewer={OWNER} />
            ))}
          </GiftPile>
          <ul
            role="list"
            className="mt-8 grid gap-3 laptop:grid-cols-2 laptop:gap-x-[22px] laptop:gap-y-[18px]"
          >
            {MY_WISHES.slice(0, 2).map((item) => (
              <li key={item.id}>
                <OwnerCard
                  cloth={clothFor(item.id)}
                  title={item.title}
                  store={item.store}
                  note={item.note}
                  price={item.priceCents === null ? null : formatPrice(item.priceCents)}
                />
              </li>
            ))}
          </ul>
        </Section>

        <Section id="loading" title="Loading" note="skeleton tiles">
          <GiftPile label="Loading">
            <SkeletonTile />
            <SkeletonTile />
          </GiftPile>
        </Section>

        <Section id="cloths" title="Cloths" note="six patterns, picked by id">
          <ul role="list" className="grid grid-cols-3 gap-4 sm:grid-cols-6">
            {CLOTHS.map((cloth) => (
              <li key={cloth} className="flex flex-col items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`cloth-${cloth} block h-16 w-full rounded-md shadow-card [background:var(--cloth)]`}
                />
                <span className="text-aside text-ink-2">{cloth}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-end gap-3">
            {["jordan", "maya", "theo", "nia", "sofia", "dee"].map((id) => (
              <MiniBundle key={id} personId={id} name={id[0].toUpperCase() + id.slice(1)} />
            ))}
            <MiniBundle personId="dee" name="Dee" size="lg" />
          </div>
        </Section>

        <Section id="buttons" title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>
              <Icon name="gift" />
              <span>I&apos;ll get this</span>
            </Button>
            <Button variant="secondary">
              <Icon name="copy" />
              <span>Copy invite link</span>
            </Button>
            <Button variant="ghost">Unclaim</Button>
            <Button disabled>I&apos;ll get this</Button>
            <Button variant="ghost" size="sm">
              <Icon name="edit" />
              <span>Edit</span>
            </Button>
            <ButtonLink href="https://example.com/" external variant="secondary">
              <Icon name="link" />
              <span>View product</span>
            </ButtonLink>
          </div>
        </Section>

        <Section id="tags" title="Tags and badges">
          <div className="flex flex-wrap items-center gap-3">
            <ClaimTag claim={CLAIMED_BY_ME.claim} />
            <ClaimTag claim={claimedBy("Grandma Ruth").claim} />
            <ClaimTag claim={CLAIMED_BY_ME.claim} size="lg" />
            <ClaimTag claim={claimedBy("Uncle Marcus").claim} size="lg" />
            <ClaimTag claim={claimedByMe({ bought: true }).claim} />
            <ClaimTag claim={claimedBy("Grandma Ruth", { bought: true }).claim} />
            <GroupTag group={{ open: true, count: 3, imIn: false, names: null }} />
            <GroupTag group={{ open: false, count: 2, imIn: true, names: null }} size="lg" />
            <NewBadge count={2} />
          </div>
        </Section>

        <Section id="cards" title="Cards and banners">
          <div className="grid gap-4 laptop:grid-cols-2">
            <Card className="p-[18px]">
              <h3 className="font-display text-section">You&apos;re getting 5 gifts</h3>
              <p className="text-label text-ink-2">for 4 people · $383 so far</p>
            </Card>
            <div className="grid gap-3 rounded-lg bg-cobalt-pale p-[18px]">
              <div>
                <h3 className="font-display text-section">Someone missing?</h3>
                <p className="mt-0.5 text-label text-ink-2">
                  Drop the invite link in the family chat.
                </p>
              </div>
              <Button variant="secondary">
                <Icon name="copy" />
                <span>Copy invite link</span>
              </Button>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <EventBanner {...OCCASIONS.off} />
          </div>
        </Section>

        <Section id="empty" title="Empty and error states">
          <div className="grid gap-4 laptop:grid-cols-3">
            <EmptyState
              title="Nothing on your list yet"
              headingLevel={3}
              cloth="lattice"
              action={
                <Button>
                  <Icon name="plus" />
                  <span>Add a first wish</span>
                </Button>
              }
            >
              Add your first wish and the family will see it wrapped up.
            </EmptyState>
            <EmptyState title="Maya hasn't added anything yet" headingLevel={3} cloth="kasuri">
              We&apos;ll show her wishes here as soon as she does.
            </EmptyState>
            <EmptyState
              title="That didn't load"
              headingLevel={3}
              cloth="cloud"
              action={
                <Button variant="secondary">
                  <Icon name="retry" />
                  <span>Try again</span>
                </Button>
              }
            >
              Check your connection and give it another go.
            </EmptyState>
          </div>
        </Section>

        <p className="mt-12 text-label text-ink-2">
          See a whole list built from the same data:{" "}
          <Link href="/dev/ui/list" className="font-bold text-cobalt">
            Aunt Dee&apos;s list
          </Link>
          .
        </p>
      </main>
    </>
  );
}

function Section({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-12 laptop:mt-16">
      <h2 id={`${id}-h`} className="mb-6 flex items-baseline gap-2 font-display text-section">
        {title}
        {note && <span className="font-body text-aside text-ink-2">{note}</span>}
      </h2>
      {children}
    </section>
  );
}

/** The owner's own wish as a plain card with a cloth edge (the My list screen, #11). */
function OwnerCard({
  cloth,
  title,
  store,
  note,
  price,
}: {
  cloth: (typeof CLOTHS)[number];
  title: string;
  store?: string;
  note?: string;
  price: string | null;
}) {
  return (
    <Card cloth={cloth}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto]">
        <div className="pt-3.5 pr-2 pb-1 pl-4">
          <h3 className="text-lead leading-[1.3] font-bold">{title}</h3>
          {store && <p className="text-aside text-ink-2">{store}</p>}
          {note && <p className="mt-1 text-label text-ink-2 italic">{note}</p>}
        </div>
        {price && <p className="pt-3.5 pr-4 pl-2 font-display text-section">{price}</p>}
      </div>
      <div className="flex gap-1 px-2 pb-1.5">
        <Button variant="ghost" size="sm">
          <Icon name="edit" />
          <span>Edit</span>
        </Button>
        <Button variant="ghost" size="sm">
          <Icon name="trash" />
          <span>Remove</span>
        </Button>
      </div>
    </Card>
  );
}
