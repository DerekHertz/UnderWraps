import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { ShoppingEntry, ShoppingTotals } from "@/claims/totals";
import { memberPath } from "@/lists/paths";
import type { ShoppingTabPerson } from "@/off-list/shopping";
import { BundleThumb } from "@/ui/bundle/BundleThumb";
import type { WrapForm } from "@/ui/bundle/wrap";
import { Card } from "@/ui/Card";
import { joinNames } from "@/ui/claim";
import { clothFor } from "@/ui/cloth/cloth";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { EmptyState } from "@/ui/EmptyState";
import { FreshOnReturn } from "@/ui/FreshOnReturn";
import { formatPrice, shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { ClothStrip, SnowSheet } from "@/ui/shell/Band";
import { ShoppingSkeleton } from "@/ui/shell/RouteLoading";
import { StateChip } from "@/ui/StateChip";
import { SignedInHeader } from "../SignedInHeader";
import { shoppingTab } from "../tabData";
import { BoughtToggle } from "./BoughtToggle";
import { EntryTitle } from "./EntryTitle";
import { NotOnTheList } from "./NotOnTheList";
import { SHOPPING_SHEET, ShoppingBand } from "./ShoppingBand";

export const metadata: Metadata = { title: "My shopping list" };

/**
 * My shopping list (#52): every gift you're getting, grouped by who it's for under their cloth, each
 * gift a small bundle tied in its claimer's cloth as tightly as on their pile, with what's bought
 * and what you've spent. Only ever your own claims and the group gifts you're in, all on other
 * people's lists: nothing here is about your own wishes (see getShoppingList). Under each person,
 * the gifts you bought them off their list (DER-105), never anyone else's, and never any bought for
 * you (see offListGiftsIGave).
 */
export default function ShoppingPage() {
  return (
    <>
      <SignedInHeader current="shopping" />
      <FreshOnReturn />
      <main>
        <ShoppingBand />
        <SnowSheet className={SHOPPING_SHEET}>
          <Suspense fallback={<ShoppingSkeleton />}>
            <Shopping />
          </Suspense>
        </SnowSheet>
      </main>
    </>
  );
}

async function Shopping() {
  const { people, totals } = await shoppingTab();
  if (people.length === 0) {
    return (
      <EmptyState title="Nothing to buy yet" cloth="lattice" className="laptop:col-span-2">
        Open someone&apos;s list and pick a gift. Everything you&apos;re getting shows up here.
      </EmptyState>
    );
  }
  const offList = people.reduce((sum, person) => sum + person.offList.length, 0);
  return (
    <>
      <div className="laptop:sticky laptop:top-6 laptop:col-start-2 laptop:row-start-1">
        <Totals totals={totals} offList={offList} />
      </div>
      <div className="grid gap-[30px] laptop:col-start-1 laptop:row-start-1">
        {people.map((person) => (
          <Person key={person.id} person={person} />
        ))}
      </div>
    </>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** `offList`: how many gifts you bought off people's lists, which have no price to add. */
function Totals({ totals, offList }: { totals: ShoppingTotals; offList: number }) {
  const { claimed, recipients, bought, unpriced, group } = totals;
  const notes = [
    unpriced > 0 &&
      (unpriced === 1
        ? "1 bought gift has no price, so it isn't in spent."
        : `${unpriced} bought gifts have no price, so they aren't in spent.`),
    group > 0 &&
      claimed > 0 &&
      `Plus ${plural(group, "group gift")}, settled outside the app and not counted here.`,
    claimed === 0 &&
      group > 0 &&
      "Group gifts are settled outside the app, so nothing is counted here.",
    offList > 0 &&
      (claimed > 0 || group > 0) &&
      `Plus ${plural(offList, "gift")} not on the list, with no price to count.`,
  ].filter((note): note is string => typeof note === "string");
  return (
    <Card className="p-4 laptop:p-5">
      <section aria-label="Totals" className="grid gap-1.5">
        <h2 className="font-display text-section">
          {claimed > 0
            ? `You're getting ${plural(claimed, "gift")}`
            : group > 0
              ? `You're in on ${plural(group, "group gift")}`
              : `You bought ${plural(offList, "gift")} not on the list`}
        </h2>
        {claimed > 0 && (
          <p className="text-label text-ink-soft">
            for {plural(recipients, "person", "people")} · {bought} bought ·{" "}
            <b className="font-semibold text-ink">{formatPrice(totals.spentCents)} spent</b>
          </p>
        )}
        {notes.map((note) => (
          <p key={note} className="text-aside text-ink-soft">
            {note}
          </p>
        ))}
      </section>
    </Card>
  );
}

function Person({ person }: { person: ShoppingTabPerson }) {
  const headingId = `for-${person.id}`;
  return (
    <section aria-labelledby={headingId} className="rounded-panel bg-surface shadow-panel">
      <ClothStrip
        cloth={clothFor(person.id)}
        className="flex items-center gap-3 rounded-t-panel py-2.5 pr-2.5 pl-3 laptop:pr-4 laptop:pl-3.5"
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-snow shadow-float">
          <PersonBundle memberId={person.id} size={38} />
        </span>
        <h2 id={headingId} className="min-w-0 flex-1 font-display text-section break-words">
          For {person.displayName}
        </h2>
        <Link
          href={memberPath(person.id)}
          className="inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-control px-1.5 text-label font-semibold no-underline hover:underline"
        >
          <span>List</span>
          <Icon name="forward" size={18} />
        </Link>
      </ClothStrip>
      {person.entries.length > 0 && (
        <ul
          aria-label={`Gifts for ${person.displayName}`}
          className="grid [&>li+li]:border-t [&>li+li]:border-line"
        >
          {person.entries.map((entry) => (
            <Entry key={entry.itemId} entry={entry} />
          ))}
        </ul>
      )}
      <NotOnTheList
        recipient={{ id: person.id, displayName: person.displayName }}
        gifts={person.offList}
        divided={person.entries.length > 0}
      />
    </section>
  );
}

function formOf(entry: ShoppingEntry): WrapForm {
  if (entry.bought) return "bought";
  return entry.group ? "chip-in" : "claimed";
}

/**
 * One gift: its bundle, its name (linking to the shop), its price ("Group" for a group gift), the
 * group, and the bought switch for the organizer; a contributor sees a Bought chip instead.
 */
function Entry({ entry }: { entry: ShoppingEntry }) {
  const organizes = entry.role !== "contributor";
  const price = entry.group
    ? "Group"
    : entry.priceCents === null
      ? "No price"
      : formatPrice(entry.priceCents);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 px-3.5 pt-2.5 pb-3.5 laptop:gap-x-[18px] laptop:px-[18px]">
      <BundleThumb
        imageUrl={entry.imageUrl}
        form={formOf(entry)}
        cloth={clothFor(entry.claimerId)}
        className="mt-1"
      />
      <div className="grid min-w-0 content-start gap-1">
        <div className="flex items-start justify-between gap-3">
          <EntryTitle title={entry.title} url={entry.url} />
          <span className="num inline-flex min-h-11 shrink-0 items-center font-display text-[18px] font-bold text-ink">
            {price}
          </span>
        </div>
        {(entry.group || (!organizes && entry.bought)) && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-aside text-ink-soft">
            {!organizes && entry.bought && (
              <StateChip mine bought>
                Bought
              </StateChip>
            )}
            {entry.group && <span>{groupWords(entry)}</span>}
          </p>
        )}
        {organizes && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <BoughtToggle itemId={entry.itemId} claimId={entry.claimId} bought={entry.bought} />
          </div>
        )}
      </div>
    </li>
  );
}

function groupWords({ role, group }: ShoppingEntry): string {
  if (!group) return "";
  const others = joinNames(group.others.map(shortName));
  const closed = group.open ? "" : " · closed";
  if (role === "organizer") {
    return `Group gift you organize${closed} · ${others ? `with ${others}` : "nobody else in yet"}`;
  }
  const organizer = shortName(group.organizerName);
  return `Group gift · ${organizer} organizes${closed} · you're in${others ? ` with ${others}` : ""}`;
}
