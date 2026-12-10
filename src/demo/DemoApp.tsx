"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { APP_NAME } from "@/config/app";
import { firstName, privacyNote, wishCount } from "@/lists/labels";
import { GiverBundle } from "@/ui/bundle/GiverBundle";
import { OwnerBundle } from "@/ui/bundle/OwnerBundle";
import { Pile } from "@/ui/bundle/Pile";
import { PileFilter } from "@/ui/bundle/PileFilter";
import { giverWrap } from "@/ui/bundle/wrap";
import type { Claim } from "@/ui/claim";
import { Button } from "@/ui/Button";
import { ClaimSlot, type UnclaimConfirm } from "@/ui/ClaimSlot";
import { Mark } from "@/ui/cloth/Mark";
import { formatPrice } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { Segmented } from "@/ui/Segmented";
import { Sheet } from "@/ui/Sheet";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { DemoShopping } from "./DemoShopping";
import { PEOPLE, RECIPIENTS, YOU, type PersonId, type RecipientId } from "./family";
import {
  chipIn,
  claimerOf,
  claimWish,
  giverClaim,
  groupPeople,
  INITIAL_STATE,
  leaveChipIn,
  ownerWishes,
  setBought,
  setChipIn,
  shoppingList,
  unclaimWish,
  wishesOf,
  type DemoState,
} from "./state";

/** Whose eyes the demo shows: Pip's (the giver), or a recipient's own. */
type LookAs = typeof YOU | RecipientId;
/** What Pip is looking at: someone's list, or Pip's shopping list. */
type Screen = RecipientId | "shopping";

type Act = (state: DemoState, viewer: PersonId, wishId: string) => DemoState;

/**
 * The public demo (/demo): a made-up family, in the app's own bundles, claim controls and cloths.
 * Everything lives in this component's state, so nothing is saved and a reload starts over. The
 * visitor is Pip, a giver; "Look as" switches to a recipient's own list, where no claim shows.
 */
export function DemoApp() {
  const [state, setState] = useState<DemoState>(INITIAL_STATE);
  const [lookAs, setLookAs] = useState<LookAs>(YOU);
  const [screen, setScreen] = useState<Screen>("marigold");
  const heading = useRef<HTMLHeadingElement>(null);
  // Set by goShopping(); the effect below moves focus once the shopping list is on screen.
  const focusHeading = useRef(false);

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    heading.current?.focus();
  });

  const act = (fn: Act, wishId: string) => setState((s) => fn(s, YOU, wishId));

  /** From inside an opened wish: the sheet closes as its pile goes, so focus goes to the title. */
  function goShopping() {
    focusHeading.current = true;
    setScreen("shopping");
  }

  const giving = lookAs === YOU;
  const owner: RecipientId | null = giving ? (screen === "shopping" ? null : screen) : lookAs;
  const cloth = owner ? PEOPLE[owner].cloth : undefined;

  return (
    <>
      <header className="appbar">
        <div className="appbar-in">
          {/* Plain anchors, not next/link: nothing from the private app is prefetched while on the
              demo, and leaving it is a full page load, so no client state crosses the boundary. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- see above: no prefetch or soft navigation into the private app */}
          <a href="/" className="brand">
            <Mark />
            <span>{APP_NAME}</span>
          </a>
          <a
            href="/sign-in"
            className="ml-auto inline-flex min-h-11 items-center rounded-control px-2 text-[15px] font-medium underline-offset-4 hover:underline"
          >
            Sign in
          </a>
        </div>
      </header>
      <main>
        <Band cloth={cloth}>
          <div className="band-row">
            <div className="min-w-0">
              <p className="mb-1">
                <span className="inline-flex items-center gap-1.5 rounded-chip bg-night-ink px-2.5 py-1 text-meta font-semibold text-white shadow-[0_0_0_1.5px_rgb(255_255_255/0.75)]">
                  Demo · made-up family
                </span>
              </p>
              <BandTitle
                heading={heading}
                giving={giving}
                owner={owner}
                state={state}
                lookAs={lookAs}
              />
            </div>
          </div>
        </Band>
        <SnowSheet>
          <Guide lookAs={lookAs} onLookAs={setLookAs} />
          {giving && (
            <Segmented
              label="Pip is looking at"
              className="mb-6"
              value={screen}
              onChange={setScreen}
              options={[
                ...RECIPIENTS.map((r) => ({ value: r, label: firstName(PEOPLE[r].name) })),
                { value: "shopping" as const, label: "Shopping list" },
              ]}
            />
          )}
          {giving && owner && (
            <GiverPile key={owner} owner={owner} state={state} act={act} goShopping={goShopping} />
          )}
          {giving && !owner && (
            <DemoShopping
              list={shoppingList(state, YOU)}
              onBought={(wishId, bought) => setState((s) => setBought(s, YOU, wishId, bought))}
              onOpenList={setScreen}
            />
          )}
          {!giving && owner && <OwnerPile key={owner} owner={owner} />}
          <p className="mt-10 text-center text-aside text-ink-soft">
            {APP_NAME} is invite-only. Everyone in this demo is made up, and nothing you do here is
            saved.
          </p>
        </SnowSheet>
      </main>
    </>
  );
}

function BandTitle({
  heading,
  giving,
  owner,
  state,
  lookAs,
}: {
  heading: RefObject<HTMLHeadingElement | null>;
  giving: boolean;
  owner: RecipientId | null;
  state: DemoState;
  lookAs: LookAs;
}) {
  if (!owner) {
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          My shopping list
        </h1>
        <p className="band-sub">
          Everything Pip is getting, by who it&apos;s for. Only Pip sees this.
        </p>
      </>
    );
  }
  const wishes = wishesOf(owner);
  if (!giving) {
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          My list
        </h1>
        <p className="band-sub">
          Looking as {PEOPLE[lookAs].name} · {wishCount(wishes.length)}, wrapped in their cloth.
        </p>
      </>
    );
  }
  const open = wishes.filter((w) => !state.claims[w.id]).length;
  const yours = wishes.filter((w) => {
    const claim = giverClaim(state, YOU, w.id);
    return claim.status === "mine" || (claim.status === "other" && claim.group?.imIn);
  }).length;
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {PEOPLE[owner].name}
      </h1>
      <p className="band-sub">
        {wishCount(wishes.length)} · {open === 0 ? "all under wraps" : `${open} still open`}
        {yours > 0 && <> · you’re getting {yours}</>}
      </p>
    </>
  );
}

const LOOK_AS_HINT: Record<LookAs, string> = {
  pip: "You’re Pip, giving. Tap one of Grandma Marigold’s wishes and pick it with “I’ll get this”. Then look as Marigold.",
  marigold:
    "This is Grandma Marigold’s own list. She sees her wishes, never who’s getting them: not yours, not anyone’s.",
  bramble:
    "This is Uncle Bramble’s own list. Whatever the family has picked for him, he can’t tell.",
};

function Guide({ lookAs, onLookAs }: { lookAs: LookAs; onLookAs: (who: LookAs) => void }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="mb-6 grid max-w-[640px] gap-3 rounded-panel bg-surface p-4 shadow-panel laptop:p-5"
    >
      <h2 id={titleId} className="font-display text-section">
        Try it with a made-up family
      </h2>
      <p className="text-label text-ink-soft">
        This is a demo with sample data. Nothing is saved: reload to start over.
      </p>
      <Segmented
        label="Look as"
        value={lookAs}
        onChange={onLookAs}
        options={[
          { value: YOU, label: "Pip (you)" },
          ...RECIPIENTS.map((r) => ({ value: r, label: firstName(PEOPLE[r].name) })),
        ]}
      />
      <p role="status" className="text-label">
        {LOOK_AS_HINT[lookAs]}
      </p>
    </section>
  );
}

/** Someone's list as Pip sees it, as on /members/[memberId]. */
function GiverPile({
  owner,
  state,
  act,
  goShopping,
}: {
  owner: RecipientId;
  state: DemoState;
  act: (fn: Act, wishId: string) => void;
  goShopping: () => void;
}) {
  const person = PEOPLE[owner];
  const wishes = wishesOf(owner);
  const open = wishes.filter((w) => !state.claims[w.id]).length;
  return (
    <PileFilter
      counts={{ all: wishes.length, open, wrapped: wishes.length - open }}
      note={
        <p className="secret secret-name">
          <Icon name="lock" size={17} strokeWidth={1.7} />
          {privacyNote(person.name)}
        </p>
      }
    >
      <Pile label={`${person.name}'s wishes`} cloth={person.cloth}>
        {wishes.map((wish) => {
          const claim = giverClaim(state, YOU, wish.id);
          const claimer = claimerOf(state, wish.id);
          return (
            <GiverBundle
              key={wish.id}
              wish={{ ...wish, imageUrl: null, url: null }}
              wrap={giverWrap(claim, claimer ? PEOPLE[claimer].cloth : person.cloth)}
              ownerCloth={person.cloth}
              ownerName={person.name}
              actions={
                <DemoClaimControl
                  claim={claim}
                  people={groupPeople(state, YOU, wish.id)}
                  ownerName={person.name}
                  run={(fn) => act(fn, wish.id)}
                  goShopping={goShopping}
                />
              }
            />
          );
        })}
      </Pile>
    </PileFilter>
  );
}

/**
 * The app's claim control (src/app/members/[memberId]/ClaimControl.tsx) acting on the demo's state
 * instead of the server: unclaiming a bought or group gift asks first, as there.
 */
function DemoClaimControl({
  claim,
  people,
  ownerName,
  run,
  goShopping,
}: {
  claim: Claim;
  people: ReturnType<typeof groupPeople>;
  ownerName: string;
  run: (fn: Act) => void;
  goShopping: () => void;
}) {
  const [confirm, setConfirm] = useState<UnclaimConfirm | null>(null);
  const done = (fn: Act) => {
    setConfirm(null);
    run(fn);
  };
  function unclaim(confirmed: boolean) {
    const mine = claim.status === "mine" ? claim : null;
    const others = (mine?.group?.count ?? 1) - 1;
    if (!confirmed && mine && (mine.bought || others > 0)) {
      setConfirm({ bought: mine.bought, contributors: others });
      return;
    }
    done(unclaimWish);
  }
  return (
    <ClaimSlot
      claim={claim}
      people={people}
      ownerName={ownerName}
      confirm={confirm}
      shoppingLink={
        <button
          type="button"
          onClick={goShopping}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 border-0 bg-transparent font-bold text-ink-soft"
        >
          <Icon name="bag" />
          <span>My shopping list</span>
        </button>
      }
      onClaim={() => done(claimWish)}
      onUnclaim={unclaim}
      onCancelUnclaim={() => setConfirm(null)}
      onBought={(bought) => done((s, v, w) => setBought(s, v, w, bought))}
      onChipInOpen={(open) => done((s, v, w) => setChipIn(s, v, w, open))}
      onChipIn={() => done(chipIn)}
      onLeave={() => done(leaveChipIn)}
    />
  );
}

/**
 * A recipient's own list, as on /my-list: open bundles in their cloth, built from ownerWishes(),
 * which takes no claims. Opening one shows the wish read-only (the app opens its editor here).
 */
function OwnerPile({ owner }: { owner: RecipientId }) {
  const person = PEOPLE[owner];
  const wishes = ownerWishes(owner);
  const [openId, setOpenId] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const opened = wishes.find((w) => w.id === openId) ?? null;
  const note = opened ? wishesOf(owner).find((w) => w.id === opened.id)?.note : null;

  function close() {
    setOpenId(null);
    opener.current?.focus();
  }

  return (
    <>
      <div className="pile-toolbar">
        <p className="secret">
          <Icon name="lock" size={17} strokeWidth={1.7} />
          Who’s getting what stays under wraps, even from {firstName(person.name)}.
        </p>
      </div>
      <Pile label={`${person.name}'s own wishes`} cloth={person.cloth}>
        {wishes.map((wish) => (
          <OwnerBundle
            key={wish.id}
            wish={wish}
            cloth={person.cloth}
            state={openId === wish.id ? "untied" : "tied"}
            onOpen={() => {
              opener.current = document.activeElement as HTMLElement | null;
              setOpenId(wish.id);
            }}
          />
        ))}
      </Pile>
      <Sheet open={opened !== null} onClose={close} labelledBy={titleId}>
        {opened && (
          <div className="grid gap-3 p-5">
            <h2 id={titleId} className="font-display text-section">
              {opened.title}
            </h2>
            {opened.priceCents !== null && (
              <p className="num font-display text-[18px] font-bold">
                {formatPrice(opened.priceCents)}
              </p>
            )}
            {note && <p className="text-label text-ink-soft">“{note}”</p>}
            <p className="text-label">
              <Icon name="lock" size={16} /> {firstName(person.name)} sees the wish, nothing more.
              In the app, this is where they edit or remove it.
            </p>
            <Button variant="quiet" data-autofocus onClick={close}>
              Close
            </Button>
          </div>
        )}
      </Sheet>
    </>
  );
}
