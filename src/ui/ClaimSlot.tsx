import Link from "next/link";
import type { ReactNode } from "react";
import { SHOPPING_PATH } from "@/claims/paths";
import { Button } from "./Button";
import { GroupBlock } from "./bundle/GroupBlock";
import type { Claim, ClaimGroup, GroupPerson } from "./claim";
import { shortName } from "./gift";
import { Icon } from "./icons";
import { ClaimTag, GroupTag } from "./Tag";

/** What to say before an unclaim that loses something: it's bought, or others are in on it. */
export type UnclaimConfirm = { bought: boolean; contributors: number };

export type ClaimHandlers = {
  onClaim?: () => void;
  /** Unclaim; `confirmed` once the person said yes to the question below. */
  onUnclaim?: (confirmed: boolean) => void;
  onCancelUnclaim?: () => void;
  onBought?: (bought: boolean) => void;
  onChipInOpen?: (open: boolean) => void;
  onChipIn?: () => void;
  onLeave?: () => void;
};

/**
 * The claim control in a gift's detail, for anyone but the list's owner: "I'll get this" on an open
 * wish; on yours, the organizer's switches (bought, open to chip-in, unclaim); on someone else's,
 * who has it, and Chip in or Leave on a group gift. A group gift you're in shows who else is (its
 * group block); `people` is only ever given to the people in it. Without handlers (the /dev gallery)
 * the buttons do nothing. `shoppingLink` stands in for the link to My shopping list (the /demo
 * page keeps its shopping list on the same page).
 */
export function ClaimSlot({
  claim,
  people = null,
  ownerName,
  pending = false,
  notice,
  confirm,
  shoppingLink = <ShoppingLink />,
  ...on
}: {
  claim: Claim;
  /** Everyone in this group gift, when you are one of them (redaction.ts `groupPeopleFor`). */
  people?: GroupPerson[] | null;
  ownerName: string;
  pending?: boolean;
  /** Why the last attempt didn't go through, read out when it changes. */
  notice?: string;
  /** Unclaim was pressed on a bought or group gift: ask before it goes. */
  confirm?: UnclaimConfirm | null;
  shoppingLink?: ReactNode;
} & ClaimHandlers) {
  const fine = "text-center text-label text-ink-soft";
  const status = notice ? (
    <p role="status" className={fine}>
      {notice}
    </p>
  ) : null;
  switch (claim.status) {
    case "open":
      return (
        <>
          <Button onClick={on.onClaim} disabled={pending}>
            <Icon name="gift" />
            <span>I&apos;ll get this</span>
          </Button>
          <p className={fine}>{shortName(ownerName)} will never see who picked it.</p>
          {status}
        </>
      );
    case "mine":
      return (
        <>
          <Tags claim={claim} people={people} />
          {claim.group && people && <GroupBlock group={claim.group} people={people} />}
          {confirm ? (
            <ConfirmUnclaim confirm={confirm} pending={pending} {...on} />
          ) : (
            <>
              <Button
                variant={claim.bought ? "quiet" : "primary"}
                onClick={bind(on.onBought, !claim.bought)}
                disabled={pending}
              >
                <Icon name={claim.bought ? "retry" : "check"} />
                <span>{claim.bought ? "Not bought yet" : "Mark bought"}</span>
              </Button>
              <Button
                variant="quiet"
                onClick={bind(on.onChipInOpen, !claim.group?.open)}
                disabled={pending}
              >
                <Icon name="people" />
                <span>{claim.group?.open ? "Close chip-in" : "Open to chip-in"}</span>
              </Button>
              <Button variant="plain" onClick={bind(on.onUnclaim, false)} disabled={pending}>
                Unclaim
              </Button>
            </>
          )}
          {status}
          {shoppingLink}
        </>
      );
    case "other": {
      const name = shortName(claim.claimerName);
      const group = claim.group;
      return (
        <>
          <Tags
            claim={claim}
            people={people}
            words={`${name} ${claim.bought ? "bought it" : "is getting this"}`}
          />
          {group?.imIn ? (
            <>
              {people && <GroupBlock group={group} people={people} />}
              <Button variant="plain" onClick={on.onLeave} disabled={pending}>
                Leave group gift
              </Button>
              {status}
              {shoppingLink}
            </>
          ) : group?.open ? (
            <>
              <Button onClick={on.onChipIn} disabled={pending}>
                <Icon name="people" />
                <span>Chip in</span>
              </Button>
              <p className={fine}>
                {notice ?? `${name} is organizing. Settle up with them; no amounts here.`}
              </p>
            </>
          ) : (
            <>
              <Button disabled>I&apos;ll get this</Button>
              <p className={fine}>
                {notice ?? `${name} already has it covered. Maybe another wish?`}
              </p>
            </>
          )}
        </>
      );
    }
  }
}

/** Who has it, and a group gift's count unless its group block (`people`) says that below. */
function Tags({
  claim,
  people,
  words,
}: {
  claim: Exclude<Claim, { status: "open" }>;
  people: GroupPerson[] | null;
  words?: string;
}) {
  const group: ClaimGroup | null = people ? null : claim.group;
  return (
    <div className="flex flex-wrap gap-1.5 self-start">
      <ClaimTag claim={claim} size="lg">
        {words}
      </ClaimTag>
      {group && <GroupTag group={group} size="lg" />}
    </div>
  );
}

function ConfirmUnclaim({
  confirm,
  pending,
  onUnclaim,
  onCancelUnclaim,
}: { confirm: UnclaimConfirm; pending: boolean } & ClaimHandlers) {
  const others = confirm.contributors;
  const lost = [
    confirm.bought && "It's marked bought.",
    others > 0 &&
      `${others === 1 ? "1 person" : `${others} people`} chipped in; they'll be dropped from it.`,
  ].filter(Boolean);
  return (
    <div
      role="alertdialog"
      aria-label="Unclaim this gift?"
      className="grid gap-2 rounded-control bg-ground p-3"
    >
      <p className="font-bold">Unclaim this gift?</p>
      <p className="text-label text-ink-soft">{lost.join(" ")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={bind(onUnclaim, true)} disabled={pending}>
          Yes, unclaim
        </Button>
        <Button size="sm" variant="plain" onClick={onCancelUnclaim} disabled={pending}>
          Keep it
        </Button>
      </div>
    </div>
  );
}

/**
 * `handler` called with `value`, or nothing without a handler: the /dev gallery renders this on the
 * server, where a button can't carry a function.
 */
function bind<T>(handler: ((value: T) => void) | undefined, value: T) {
  return handler && (() => handler(value));
}

function ShoppingLink() {
  return (
    <Link
      href={SHOPPING_PATH}
      className="inline-flex min-h-11 items-center justify-center gap-1 font-bold text-ink-soft no-underline"
    >
      <Icon name="bag" />
      <span>My shopping list</span>
    </Link>
  );
}
