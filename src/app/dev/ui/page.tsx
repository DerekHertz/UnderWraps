import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Button, ButtonLink } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { CLAIMED_BY_ME, claimedBy, claimedByMe, OPEN, OWNER } from "@/ui/claim";
import { EmptyState } from "@/ui/EmptyState";
import { CLOTHS, clothFor, formatPrice } from "@/ui/gift";
import { GiftPile } from "@/ui/GiftPile";
import { Icon } from "@/ui/icons";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { SkeletonTile } from "@/ui/Skeleton";
import { ClaimTag, GroupTag, NewBadge } from "@/ui/Tag";
import { WrappedTile } from "@/ui/WrappedTile";
import { ClaimSlot } from "@/ui/ClaimSlot";
import { DYE_NAMES, PATTERN_NAMES, clothFor as personCloth } from "@/ui/cloth/cloth";
import { FIELD, LABEL } from "@/ui/Field";
import { AppBar } from "@/ui/shell/AppBar";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { StateChip } from "@/ui/StateChip";
import { cx } from "@/ui/cx";
import { DEE_WISHES, DEV_HREFS, MY_WISHES, OWNER_NAME, VIEWER } from "./fixtures";
import { SegmentedDemo } from "./SegmentedDemo";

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
      <AppBar current="family" viewer={VIEWER} hrefs={DEV_HREFS} />
      <main>
        <Band>
          <div className="band-row">
            <div>
              <h1>Design system</h1>
              <p className="band-sub max-w-[46ch]">
                Tokens, primitives, the cloth system and the wish tile, with fake data. Add
                ?season=off to see the page without the winter layer.
              </p>
            </div>
          </div>
        </Band>
        <SnowSheet>
          <Section
            id="primitives"
            title="Primitives"
            note="11px controls, never pills, 44px and up"
          >
            <div className="grid gap-6 laptop:grid-cols-2">
              <Card className="grid gap-4 p-[18px]">
                <div className="flex flex-wrap items-center gap-3">
                  <Button>Mark it bought</Button>
                  <Button variant="quiet">Leave the group</Button>
                  <Button disabled>Saving…</Button>
                  <Button variant="plain" size="sm">
                    <Icon name="edit" />
                    <span>Edit</span>
                  </Button>
                </div>
                <label className={cx("grid gap-1.5", LABEL)}>
                  What is it?
                  <input
                    className={cx(FIELD, "font-normal")}
                    defaultValue="Everlane Alpaca Crew, Oat"
                  />
                </label>
                <label className={cx("grid gap-1.5", LABEL)}>
                  Price
                  <input className={cx(FIELD, "font-normal")} aria-invalid defaultValue="twelve" />
                  <span className="text-label font-semibold text-berry">
                    Use a number, like 128.
                  </span>
                </label>
                <p className="flex items-center gap-1.5 text-aside font-medium text-pine">
                  <Icon name="check" size={17} />
                  Found it on everlane.com. Fix anything that looks off.
                </p>
                <SegmentedDemo />
              </Card>
              <div
                className="band band-cloth grid content-start gap-4 self-start rounded-panel p-[18px]"
                style={{ "--dye": "#a3262d" } as CSSProperties}
              >
                <p className="font-display text-section">On cloth</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="on-cloth">
                    <Icon name="plus" />
                    <span>Add a wish</span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StateChip>Marcus has it</StateChip>
                  <StateChip mine>Yours</StateChip>
                  <StateChip mine>You + 2 chipping in</StateChip>
                  <StateChip bought>Priya · bought</StateChip>
                </div>
              </div>
            </div>
          </Section>

          <Section id="cloth" title="Cloth" note="nine dyes, seven patterns, one per person">
            <ul role="list" className="grid gap-3 sm:grid-cols-3">
              {DYE_NAMES.map((dye, i) => (
                <li key={dye}>
                  <Band
                    cloth={{ dye, pattern: PATTERN_NAMES[i % PATTERN_NAMES.length] }}
                    className="rounded-panel [&_.band-in]:p-4"
                  >
                    <p className="font-display text-section">{dye}</p>
                    <p className="band-sub">{PATTERN_NAMES[i % PATTERN_NAMES.length]}</p>
                  </Band>
                </li>
              ))}
            </ul>
            <div className="mt-6 flex flex-wrap items-end gap-3">
              {["jordan", "maya", "theo", "nia", "sofia", "dee"].map((id) => (
                <span key={id} className="grid justify-items-center gap-1 text-aside text-ink-soft">
                  <PersonBundle memberId={id} size={56} />
                  {id} · {personCloth(id).pattern}-{personCloth(id).dye}
                </span>
              ))}
              <PersonBundle memberId="dee" size={104} />
              <PersonBundle memberId="dee" size={148} />
              <PersonBundle memberId="jordan" size={34} />
            </div>
          </Section>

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

          <Section id="cloths" title="Wish cloths" note="until #71: six patterns, picked by id">
            <ul role="list" className="grid grid-cols-3 gap-4 sm:grid-cols-6">
              {CLOTHS.map((cloth) => (
                <li key={cloth} className="flex flex-col items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`cloth-${cloth} block h-16 w-full rounded-control shadow-panel [background:var(--cloth)]`}
                  />
                  <span className="text-aside text-ink-soft">{cloth}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="buttons" title="Buttons">
            <div className="flex flex-wrap items-center gap-3">
              <Button>
                <Icon name="gift" />
                <span>I&apos;ll get this</span>
              </Button>
              <Button variant="quiet">
                <Icon name="copy" />
                <span>Copy invite link</span>
              </Button>
              <Button variant="plain">Unclaim</Button>
              <Button disabled>I&apos;ll get this</Button>
              <Button variant="plain" size="sm">
                <Icon name="edit" />
                <span>Edit</span>
              </Button>
              <ButtonLink href="https://example.com/" external variant="quiet">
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

          <Section id="cards" title="Panels">
            <div className="grid gap-4 laptop:grid-cols-2">
              <Card className="p-[18px]">
                <h3 className="font-display text-section">You&apos;re getting 5 gifts</h3>
                <p className="text-label text-ink-soft">for 4 people · $383 so far</p>
              </Card>
              <div className="grid gap-3 rounded-panel bg-sunk p-[18px]">
                <div>
                  <h3 className="font-display text-section">Someone missing?</h3>
                  <p className="mt-0.5 text-label text-ink-soft">
                    Drop the invite link in the family chat.
                  </p>
                </div>
                <Button variant="quiet">
                  <Icon name="copy" />
                  <span>Copy invite link</span>
                </Button>
              </div>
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
                  <Button variant="quiet">
                    <Icon name="retry" />
                    <span>Try again</span>
                  </Button>
                }
              >
                Check your connection and give it another go.
              </EmptyState>
            </div>
          </Section>

          <p className="mt-12 text-label text-ink-soft">
            See a whole list built from the same data:{" "}
            <Link href="/dev/ui/list" className="font-bold text-ink">
              Aunt Dee&apos;s list
            </Link>
            .
          </p>
        </SnowSheet>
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
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className="mt-12 first:mt-2 laptop:mt-16 laptop:first:mt-2"
    >
      <h2 id={`${id}-h`} className="mb-6 flex items-baseline gap-2 font-display text-section">
        {title}
        {note && <span className="font-body text-aside text-ink-soft">{note}</span>}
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
          {store && <p className="text-aside text-ink-soft">{store}</p>}
          {note && <p className="mt-1 text-label text-ink-soft italic">{note}</p>}
        </div>
        {price && <p className="pt-3.5 pr-4 pl-2 font-display text-section">{price}</p>}
      </div>
      <div className="flex gap-1 px-2 pb-1.5">
        <Button variant="plain" size="sm">
          <Icon name="edit" />
          <span>Edit</span>
        </Button>
        <Button variant="plain" size="sm">
          <Icon name="trash" />
          <span>Remove</span>
        </Button>
      </div>
    </Card>
  );
}
