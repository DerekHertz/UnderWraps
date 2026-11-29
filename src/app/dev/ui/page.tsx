import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Button, ButtonLink } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { GiverBundle } from "@/ui/bundle/GiverBundle";
import { Pile } from "@/ui/bundle/Pile";
import { giverWrap } from "@/ui/bundle/wrap";
import { CLAIMED_BY_ME, claimedBy, claimedByMe } from "@/ui/claim";
import { EmptyState } from "@/ui/EmptyState";
import { CLOTHS } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { SeasonScript } from "@/ui/season/SeasonScript";
import { ClaimTag, GroupTag, NewBadge } from "@/ui/Tag";
import { ClaimSlot } from "@/ui/ClaimSlot";
import { DYE_NAMES, PATTERN_NAMES, clothFor as personCloth } from "@/ui/cloth/cloth";
import { FIELD, LABEL } from "@/ui/Field";
import { AppBar } from "@/ui/shell/AppBar";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { StateChip } from "@/ui/StateChip";
import { cx } from "@/ui/cx";
import { DEV_HREFS, OWNER, RUTH_WISHES, VIEWER } from "./fixtures";
import { SegmentedDemo } from "./SegmentedDemo";

export const metadata: Metadata = { title: "Design system · dev" };

const demo = (id: string) => {
  const found = RUTH_WISHES.find((w) => w.wish.id === id);
  if (!found) throw new Error(`No fixture ${id}`);
  return found;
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
                Tokens, primitives, the cloth system and the wish bundle, with fake data. Add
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

          <Section
            id="bundles"
            title="Wish bundles"
            note="a giver's view: open, chip-in, claimed, bought; every state has a chip"
          >
            <Pile label="Bundle states, giver" cloth={OWNER.cloth}>
              {["kettle", "oven", "kindle", "book"].map((id) => {
                const { wish, claim, claimer, people } = demo(id);
                return (
                  <GiverBundle
                    key={id}
                    wish={wish}
                    wrap={giverWrap(claim, claimer?.cloth ?? OWNER.cloth)}
                    ownerCloth={OWNER.cloth}
                    ownerName={OWNER.name}
                    actions={<ClaimSlot claim={claim} people={people} ownerName={OWNER.name} />}
                  />
                );
              })}
            </Pile>
            <p className="mt-8 text-label text-ink-soft">
              Whole screens from the same data:{" "}
              <Link href="/dev/ui/list" className="font-bold text-ink">
                Ruth&apos;s list
              </Link>{" "}
              as a giver, and{" "}
              <Link href="/dev/ui/owner" className="font-bold text-ink">
                My list
              </Link>{" "}
              as its owner, where every wish is open (Add a wish opens the new-wish sheet), and{" "}
              <Link href="/dev/ui/import" className="font-bold text-ink">
                adding wishes from links
              </Link>
              .
            </p>
          </Section>

          <Section id="cloths" title="Card cloths" note="the older patterns cards still wear">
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
